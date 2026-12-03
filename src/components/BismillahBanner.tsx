const bismillah = "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ";

export default function BismillahBanner() {
  return (
    <div className="auth-blessing">
      <div className="auth-bismillah" lang="ar" dir="rtl">
        <div className="auth-bismillah-track">
          <span dir="rtl">{bismillah}</span>
          <span dir="rtl" aria-hidden="true">
            {bismillah}
          </span>
        </div>
      </div>
    </div>
  );
}
