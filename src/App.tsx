import { useEffect, useState, type ReactNode } from "react";
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Tags,
  HandCoins,
  ReceiptText,
  Boxes,
  Users,
  ContactRound,
  Wallet,
  ChartNoAxesCombined,
  DatabaseBackup,
  Settings,
  LogOut,
  Store,
  ChevronRight,
  ShieldCheck,
  LockKeyhole,
  CircleHelp,
  PanelLeftClose,
  PanelLeftOpen,
  Eye,
  EyeOff,
} from "lucide-react";
import { api, Field, Form, State, Toast, useApp } from "./lib";
import type { Row } from "../shared/types";
import storeLogo from "./Images/LogoSaleem.png";
import DigitalClock from "./components/DigitalClock";
import BismillahBanner from "./components/BismillahBanner";
import SessionGuard from "./components/SessionGuard";
import AccountRecovery from "./components/AccountRecovery";
import Dashboard from "./pages/Dashboard";
import POS from "./pages/POS";
import { Products, Categories, Parties } from "./pages/Catalog";
import { Sales, Inventory, Purchases } from "./pages/Transactions";
import Udhar from "./pages/Udhar";
import {
  ExpensesCash,
  Reports,
  SettingsPage,
  Backups,
} from "./pages/Management";
const groups = [
  {
    label: "WORKSPACE",
    items: [
      ["Dashboard", LayoutDashboard],
      ["POS / New Sale", ShoppingCart],
    ],
  },
  {
    label: "STORE MANAGEMENT",
    items: [
      ["Products", Package],
      ["Categories", Tags],
      ["Udhar / Loans", HandCoins],
      ["Sales History", ReceiptText],
      ["Purchases", ShoppingCart],
      ["Inventory & Expiry", Boxes],
      ["Customers", Users],
      ["Suppliers", ContactRound],
    ],
  },
  {
    label: "FINANCE & SYSTEM",
    items: [
      ["Expenses & Cash", Wallet],
      ["Reports", ChartNoAxesCombined],
      ["Backup & Restore", DatabaseBackup],
      ["Settings", Settings],
    ],
  },
] as const;

export default function App() {
  const { user, page, setUser, navigate, revision, preferences } = useApp();
  const [branding, setBranding] = useState<Row>({});
  const [initialized, setInitialized] = useState<boolean>();
  const [error, setError] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [help, setHelp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [recovering, setRecovering] = useState(false);
  useEffect(() => {
    api("status")
      .then((v) => {
        setInitialized(v.initialized);
        setBranding(v.business || {});
        if (v.user) setUser(v.user);
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (user)
      api("catalog")
        .then((value) => {
          useApp.setState({ preferences: value.settings });
          setBranding({
            business_name: value.settings.business_name,
            logo_data: value.settings.logo_data,
            legacy_branding: value.settings.branding_mode !== "client",
          });
        })
        .catch(() => {});
  }, [user?.id, revision]);
  const businessName =
    (user ? preferences.business_name : branding.business_name) ||
    branding.business_name ||
    "Devzone POS";
  const businessLogo =
    (user ? preferences.logo_data : branding.logo_data) ||
    branding.logo_data ||
    ((
      user && preferences.business_name
        ? preferences.branding_mode !== "client"
        : branding.legacy_branding === true
    )
      ? storeLogo
      : "");
  useEffect(() => {
    document.title = `${businessName} · Devzone POS`;
  }, [businessName]);
  if (error)
    return (
      <main className="auth-page">
        <div className="auth-card">
          <Store size={40} />
          <h1>Devzone POS</h1>
          <p>{error}</p>
          <p>
            Close the application and open it again. If the problem continues,
            contact your software provider.
          </p>
        </div>
      </main>
    );
  if (initialized === undefined)
    return (
      <State loading>
        <div />
      </State>
    );
  if (!user)
    return (
      <>
        <main className="auth-page">
          <aside className="auth-brand">
            <StoreBrand name={businessName} logo={businessLogo} />
            <div>
              <span className="eyebrow">YOUR STORE. SIMPLY MANAGED.</span>
              <BismillahBanner />
              <h1>
                A better day
                <br />
                at the counter.
              </h1>
              <p>
                Everything you need to run your store,
                <br />
                together in one dependable workspace.
              </p>
              <div className="auth-features">
                <span>
                  <ShoppingCart size={20} />
                  Fast, simple billing
                </span>
                <span>
                  <Boxes size={20} />
                  Stock that stays in sync
                </span>
                <span>
                  <ShieldCheck size={20} />
                  Your data, on your computer
                </span>
              </div>
            </div>
            <small>Built for the way your store works.</small>
          </aside>
          <section className="auth-right">
            <div className="auth-card">
              <span className="auth-lock">
                <LockKeyhole size={25} />
              </span>
              <h2>
                {initialized ? "Welcome back" : "Let’s set up your store"}
              </h2>
              <p>
                {initialized
                  ? `Sign in to your ${businessName} workspace.`
                  : "Register your business and create its owner account. Setup is saved only on this computer."}
              </p>
              <Form
                submit={
                  initialized ? "Sign in" : "Create administrator account"
                }
                onSubmit={async (f) => {
                  const u = await api(initialized ? "login" : "setup", {
                    username: f.get("username"),
                    password: f.get("password"),
                    name: f.get("name") || "Administrator",
                    ...(!initialized
                      ? {
                          business_name: f.get("business_name"),
                          address: f.get("address") || "",
                          phone: f.get("phone") || "",
                          confirm_password: f.get("confirm_password"),
                        }
                      : {}),
                  });
                  if (!initialized)
                    setBranding({
                      business_name: String(f.get("business_name")),
                      logo_data: "",
                    });
                  setInitialized(true);
                  setShowPassword(false);
                  setUser(u);
                }}
              >
                {!initialized && (
                  <>
                    <h3 className="setup-section-title">1. Your business</h3>
                    <Field
                      label="Store / business name"
                      name="business_name"
                      required
                    />
                    <details className="setup-contact">
                      <summary>Store contact details (optional)</summary>
                      <Field label="Store phone" name="phone" />
                      <Field
                        label="Store address"
                        name="address"
                        type="textarea"
                      />
                    </details>
                    <h3 className="setup-section-title">2. Owner account</h3>
                    <Field label="Your name" name="name" required />
                  </>
                )}
                <Field label="Username" name="username" required />
                <div className="field">
                  <label htmlFor="auth-password">
                    Password <b>*</b>
                  </label>
                  <div className="auth-password-input">
                    <input
                      id="auth-password"
                      name="password"
                      aria-label="Password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={
                        initialized ? "current-password" : "new-password"
                      }
                      aria-describedby={
                        !initialized ? "auth-password-help" : undefined
                      }
                      required
                    />
                    <button
                      type="button"
                      className="auth-password-toggle"
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      aria-pressed={showPassword}
                      aria-controls="auth-password"
                      onClick={() => setShowPassword((visible) => !visible)}
                    >
                      {showPassword ? (
                        <EyeOff size={18} aria-hidden="true" />
                      ) : (
                        <Eye size={18} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {!initialized && (
                    <small id="auth-password-help">
                      Use a password or passphrase with at least 12 characters.
                      There is no default password.
                    </small>
                  )}
                </div>
                {!initialized && (
                  <Field
                    label="Confirm password"
                    name="confirm_password"
                    type="password"
                    required
                  />
                )}
              </Form>
              {initialized && (
                <button
                  className="text-btn"
                  onClick={() => setRecovering(true)}
                >
                  Forgot owner password?
                </button>
              )}
              <div className="auth-offline">
                <ShieldCheck size={16} />
                Works entirely offline. Your data stays here.
              </div>
            </div>
            <footer className="auth-copyright">
              <span>Devzone POS · Store Management System</span>
              <span className="auth-developer">
                Developed by <strong>Devzone System</strong>
              </span>
            </footer>
          </section>
        </main>
        <Toast />
        {recovering && <AccountRecovery onClose={() => setRecovering(false)} />}
      </>
    );
  const activePage = user.role === "cashier" ? "POS / New Sale" : page;
  const navigation = groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        ([name]) => user.role === "admin" || name === "POS / New Sale",
      ),
    }))
    .filter((group) => group.items.length > 0);
  const pages: Record<string, ReactNode> = {
    Dashboard: <Dashboard />,
    "POS / New Sale": <POS />,
    Products: <Products />,
    Categories: <Categories />,
    "Udhar / Loans": <Udhar />,
    "Sales History": <Sales />,
    Purchases: <Purchases />,
    "Inventory & Expiry": <Inventory />,
    Customers: <Parties kind="customer" />,
    Suppliers: <Parties kind="supplier" />,
    "Expenses & Cash": <ExpensesCash />,
    Reports: <Reports />,
    "Backup & Restore": <Backups />,
    Settings: <SettingsPage />,
  };
  return (
    <div className={`app ${collapsed ? "collapsed" : ""}`}>
      <SessionGuard />
      <aside className="sidebar">
        <StoreBrand name={businessName} logo={businessLogo} />
        <nav>
          {navigation.map((group) => (
            <div className="nav-group" key={group.label}>
              <h4>{group.label}</h4>
              {group.items.map(([name, Icon]) => (
                <button
                  title={name}
                  key={name}
                  className={activePage === name ? "active" : ""}
                  onClick={() => navigate(name)}
                >
                  <Icon size={19} />
                  <span>{name}</span>
                  {activePage === name && (
                    <ChevronRight className="nav-chevron" size={15} />
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-data">
            <ShieldCheck size={20} />
            <div>
              <b>Safely stored, locally</b>
              <small>No internet required</small>
            </div>
          </div>
          <button
            className="profile"
            onClick={async () => {
              await api("logout");
              setUser(null);
            }}
            title="Sign out"
          >
            <span className="avatar">
              {user.name
                .split(" ")
                .map((n) => n[0])
                .slice(0, 2)
                .join("")}
            </span>
            <span>
              <b>{user.name}</b>
              <small>
                {user.role === "admin" ? "Administrator" : "Cashier"}
              </small>
            </span>
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-btn"
              aria-label="Toggle sidebar"
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? (
                <PanelLeftOpen size={19} />
              ) : (
                <PanelLeftClose size={19} />
              )}
            </button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <b>{activePage}</b>
          </div>
          <div className="topbar-right">
            <span className="offline">
              <span className="status-dot" />
              Offline ready
            </span>
            <DigitalClock />
            <button
              className="icon-btn"
              aria-label="Lock workspace"
              title="Lock workspace"
              onClick={async () => {
                try {
                  await api("session.lock");
                } catch {
                  // An already expired session is also returned to sign-in.
                } finally {
                  setUser(null);
                }
              }}
            >
              <LockKeyhole size={20} />
            </button>
            <button
              className="icon-btn"
              aria-label="Help"
              onClick={() => setHelp(!help)}
            >
              <CircleHelp size={20} />
            </button>
            <span className="avatar small">{user.name[0]}</span>
          </div>
        </header>
        <div className="page-content">
          {help && (
            <div className="info-banner">
              <CircleHelp size={20} />
              <div>
                <b>
                  {user.role === "cashier" ? "Cashier POS" : "Getting started"}
                </b>
                <p>
                  {user.role === "cashier" ? (
                    "Scan or search for products, check quantities, enter payment and complete the sale. Use Open register in POS and enter the starting cash before taking cash payments. Your products and stock are managed by the administrator. Discounts, price changes and khata sales follow the administrator's permissions."
                  ) : (
                    <>
                      Open a cash register in POS or Expenses &amp; Cash. In
                      Purchases → New purchase, select or add a supplier and
                      save the purchase bill. Open the saved bill and select Add
                      to inventory to make its products available. Track
                      supplier dues in Udhar / Loans. Use POS to scan a barcode
                      and press Enter. Configure a backup folder in Backup &
                      Restore.
                    </>
                  )}
                </p>
              </div>
              <button className="btn" onClick={() => setHelp(false)}>
                Got it
              </button>
            </div>
          )}
          {pages[activePage]}
        </div>
        <footer className="app-footer">
          <span>{businessName}</span>
          <span>
            <LockKeyhole size={12} />
            Local database · PKR
          </span>
        </footer>
      </main>
      <Toast />
    </div>
  );
}
function StoreBrand({ name, logo }: { name: string; logo: string }) {
  return (
    <div className="brand brand-image">
      {logo ? (
        <img className="brand-logo" src={logo} alt={name} />
      ) : (
        <div className="brand-identity">
          <Store size={36} aria-hidden="true" />
          <strong>{name}</strong>
        </div>
      )}
    </div>
  );
}
