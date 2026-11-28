import { useEffect, useMemo, useState } from "react";
import { Clock3 } from "lucide-react";
import { displayDate } from "../../shared/display";
import { useApp } from "../lib";

export default function DigitalClock() {
  const [now, setNow] = useState(() => new Date());
  const preferences = useApp((state) => state.preferences);
  const formatter = useMemo(
    () =>
      new Intl.DateTimeFormat("en-PK", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: preferences.time_format === "12h" ? "h12" : "h23",
      }),
    [preferences.time_format],
  );

  useEffect(() => {
    let timer: number;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    const resync = () => {
      if (!document.hidden) {
        window.clearTimeout(timer);
        tick();
      }
    };
    tick();
    window.addEventListener("focus", resync);
    document.addEventListener("visibilitychange", resync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", resync);
      document.removeEventListener("visibilitychange", resync);
    };
  }, []);

  const parts = formatter.formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)?.value || "";
  const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const date = displayDate(localDate, preferences);
  const weekday = now.toLocaleDateString("en-PK", { weekday: "short" });

  return (
    <div className="digital-clock" title="Local computer time">
      <span className="clock-icon" aria-hidden="true">
        <Clock3 size={17} />
      </span>
      <div className="clock-content">
        <time
          dateTime={now.toISOString()}
          aria-label={`${formatter.format(now)}, ${weekday}, ${date}`}
        >
          <span className="clock-face" aria-hidden="true">
            {(["hour", "minute", "second"] as const).map((unit, index) => (
              <span className={`clock-unit clock-${unit}`} key={unit}>
                {index > 0 && <span className="clock-separator">:</span>}
                {[...part(unit)].map((digit, position) => (
                  <span className="clock-digit" key={`${position}-${digit}`}>
                    {digit}
                  </span>
                ))}
              </span>
            ))}
            {part("dayPeriod") && (
              <span className="clock-period">{part("dayPeriod")}</span>
            )}
          </span>
        </time>
        <span className="clock-date">
          <span className="clock-weekday">
            {weekday}
            <span className="clock-date-divider">·</span>
          </span>
          {date}
        </span>
      </div>
    </div>
  );
}
