import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  scryptSync,
} from "node:crypto";
import {
  appendFileSync,
  closeSync,
  createReadStream,
  createWriteStream,
  openSync,
  readSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { Writable } from "node:stream";
import { z } from "zod";

const magic = Buffer.from("DEVZONE-POS-BACKUP\n");
const wrapped = z
  .object({
    salt: z.string().max(64),
    iv: z.string().max(64),
    tag: z.string().max(64),
    data: z.string().max(1024),
  })
  .strict();
const protectionSchema = z
  .object({
    version: z.literal(1),
    publicKey: z.string().max(256),
    privateKey: wrapped,
  })
  .strict();
export type BackupProtection = z.infer<typeof protectionSchema>;
const headerSchema = protectionSchema
  .extend({ ephemeralKey: z.string().max(256), iv: z.string().max(64) })
  .strict();
const decode = (text: string, bytes?: number) => {
  const b = Buffer.from(text, "base64");
  if (b.toString("base64") !== text || (bytes && b.length !== bytes))
    throw new Error("Invalid encrypted backup metadata.");
  return b;
};
const keyFromPassword = (password: string, salt: Buffer) =>
  scryptSync(password, salt, 32, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  });
const wrapAAD = Buffer.from("Devzone POS backup private key v1");
export function createBackupProtection(passphrase: string): BackupProtection {
  const pair = generateKeyPairSync("x25519");
  const salt = randomBytes(16),
    iv = randomBytes(12),
    key = keyFromPassword(passphrase, salt);
  const privateBytes = pair.privateKey.export({ type: "pkcs8", format: "der" });
  try {
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(wrapAAD);
    const data = Buffer.concat([cipher.update(privateBytes), cipher.final()]);
    return {
      version: 1,
      publicKey: pair.publicKey
        .export({ type: "spki", format: "der" })
        .toString("base64"),
      privateKey: {
        salt: salt.toString("base64"),
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        data: data.toString("base64"),
      },
    };
  } finally {
    key.fill(0);
    privateBytes.fill(0);
  }
}
export function parseBackupProtection(value: unknown) {
  return protectionSchema.parse(value);
}
function header(filename: string) {
  const size = statSync(filename).size;
  if (size > 4 * 1024 * 1024 * 1024 + 8192 || size < magic.length + 4 + 16)
    throw new Error("Invalid encrypted backup size.");
  const fd = openSync(filename, "r");
  try {
    const prefix = Buffer.alloc(magic.length + 4);
    if (
      readSync(fd, prefix, 0, prefix.length, 0) !== prefix.length ||
      !prefix.subarray(0, magic.length).equals(magic)
    )
      throw new Error("Unsupported encrypted backup format.");
    const length = prefix.readUInt32BE(magic.length);
    if (length < 1 || length > 4096 || size <= prefix.length + length + 16)
      throw new Error("Invalid encrypted backup header.");
    const json = Buffer.alloc(length);
    if (readSync(fd, json, 0, length, prefix.length) !== length)
      throw new Error("Incomplete encrypted backup header.");
    const tag = Buffer.alloc(16);
    if (readSync(fd, tag, 0, 16, size - 16) !== 16)
      throw new Error("Incomplete encrypted backup.");
    return {
      value: headerSchema.parse(JSON.parse(json.toString("utf8"))),
      aad: Buffer.concat([prefix, json]),
      start: prefix.length + length,
      end: size - 17,
      tag,
    };
  } finally {
    closeSync(fd);
  }
}
export function isEncryptedBackup(filename: string) {
  const fd = openSync(filename, "r");
  try {
    const prefix = Buffer.alloc(magic.length);
    return (
      readSync(fd, prefix, 0, prefix.length, 0) === prefix.length &&
      prefix.equals(magic)
    );
  } finally {
    closeSync(fd);
  }
}
function sharedKey(
  privateKey: ReturnType<typeof createPrivateKey>,
  publicKey: string,
) {
  const shared = diffieHellman({
    privateKey,
    publicKey: createPublicKey({
      key: decode(publicKey),
      type: "spki",
      format: "der",
    }),
  });
  try {
    return Buffer.from(
      hkdfSync(
        "sha256",
        shared,
        Buffer.alloc(0),
        "Devzone POS backup data v1",
        32,
      ),
    );
  } finally {
    shared.fill(0);
  }
}
function decipher(key: Buffer, info: ReturnType<typeof header>) {
  const d = createDecipheriv("aes-256-gcm", key, decode(info.value.iv, 12));
  d.setAAD(info.aad);
  d.setAuthTag(info.tag);
  return d;
}
export async function encryptSnapshot(
  input: string,
  output: string,
  protection: BackupProtection,
) {
  const pair = generateKeyPairSync("x25519");
  const key = sharedKey(pair.privateKey, protection.publicKey);
  const iv = randomBytes(12);
  const value = {
    ...parseBackupProtection(protection),
    ephemeralKey: pair.publicKey
      .export({ type: "spki", format: "der" })
      .toString("base64"),
    iv: iv.toString("base64"),
  };
  const json = Buffer.from(JSON.stringify(value));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(json.length);
  const aad = Buffer.concat([magic, length, json]);
  let created = false;
  try {
    writeFileSync(output, aad, { flag: "wx", mode: 0o600 });
    created = true;
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad);
    const original = createHash("sha256"),
      source = createReadStream(input);
    source.on("data", (chunk) => original.update(chunk));
    await pipeline(source, cipher, createWriteStream(output, { flags: "a" }));
    appendFileSync(output, cipher.getAuthTag());
    // Read back and authenticate the published candidate without writing another
    // plaintext copy. Only a verified snapshot may be renamed as complete.
    const info = header(output),
      verified = createHash("sha256");
    await pipeline(
      createReadStream(output, { start: info.start, end: info.end }),
      decipher(key, info),
      new Writable({
        write(chunk, _encoding, done) {
          verified.update(chunk);
          done();
        },
      }),
    );
    if (original.digest("hex") !== verified.digest("hex"))
      throw new Error("Encrypted backup verification failed.");
  } catch (error) {
    if (created)
      try {
        unlinkSync(output);
      } catch {}
    throw error;
  } finally {
    key.fill(0);
  }
}
export async function decryptSnapshot(
  input: string,
  output: string,
  passphrase: string,
) {
  const info = header(input);
  let key: Buffer | undefined;
  let created = false;
  try {
    const passwordKey = keyFromPassword(
      passphrase,
      decode(info.value.privateKey.salt, 16),
    );
    let privateBytes: Buffer;
    try {
      const unwrap = createDecipheriv(
        "aes-256-gcm",
        passwordKey,
        decode(info.value.privateKey.iv, 12),
      );
      unwrap.setAAD(wrapAAD);
      unwrap.setAuthTag(decode(info.value.privateKey.tag, 16));
      privateBytes = Buffer.concat([
        unwrap.update(decode(info.value.privateKey.data)),
        unwrap.final(),
      ]);
    } finally {
      passwordKey.fill(0);
    }
    try {
      key = sharedKey(
        createPrivateKey({ key: privateBytes, type: "pkcs8", format: "der" }),
        info.value.ephemeralKey,
      );
    } finally {
      privateBytes.fill(0);
    }
    const decrypt = decipher(key, info);
    const fd = openSync(output, "wx", 0o600);
    created = true;
    await pipeline(
      createReadStream(input, { start: info.start, end: info.end }),
      decrypt,
      createWriteStream(output, { fd, autoClose: true }),
    );
  } catch {
    if (created)
      try {
        unlinkSync(output);
      } catch {}
    throw new Error(
      "Unable to decrypt backup. Check the passphrase and that the file is complete and unchanged.",
    );
  } finally {
    key?.fill(0);
  }
}
