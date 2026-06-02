#!/usr/bin/env node

// Claude Code присылает JSON в stdin асинхронно, по кускам.
// Копим всё в строку, парсим в конце на событии 'end'.
let raw_input = "";
process.stdin.on("data", (chunk) => { raw_input += chunk; });

process.stdin.on("end", () => {
  // Парсим JSON. Если данные битые — отдаём пустую строку, не падаем.
  let data;
  try {
    data = JSON.parse(raw_input);
  } catch (e) {
    console.log("");
    return;
  }

  const model_name = data.model.display_name;

  // ANSI-цвета терминала.
  const green = "\x1b[32m";
  const yellow = "\x1b[33m";
  const red = "\x1b[31m";
  const dim = "\x1b[2m";   // приглушённый — для времени сброса и подписки
  const reset = "\x1b[0m";

  // Месяцы в родительном падеже: "14 июня", а не "14 июнь".
  const months_ru = ["января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря"];

  // ===== ДЕНЬ СПИСАНИЯ ПОДПИСКИ =====
  // Хардкод вынужденный: Claude Code не передаёт дату подписки скрипту.
  // Подставь СВОЙ день месяца, когда списывается оплата.
  const billing_day = 14;

  // ---- Форматирование времени сброса лимита ----
  // mode = "time" -> "→ 21:40 (4h58m)"  (для 5h: часы + сколько осталось)
  // mode = "date" -> "→ до 14 июня"      (для 7d: дата словами)
  const format_reset = (resets_at, mode) => {
    if (resets_at == null) return "";
    const d = new Date(resets_at * 1000); // Unix-секунды -> миллисекунды

    if (mode === "date") {
      const day = d.getDate();
      const month = months_ru[d.getMonth()];
      return `→ до ${day} ${month}`;
    }

    // mode === "time"
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    const clock = `${hh}:${mm}`;

    const ms_left = d.getTime() - Date.now();
    if (ms_left <= 0) return `→ ${clock}`; // окно уже должно сброситься

    const total_min = Math.floor(ms_left / 60000);
    const hours = Math.floor(total_min / 60);
    const mins = total_min % 60;
    return `→ ${clock} (${hours}h${mins}m)`;
  };

  // ---- Ближайшая дата продления подписки ----
  // Считает от billing_day и катится от месяца к месяцу.
  const format_subscription = () => {
    const now = new Date();
    let year = now.getFullYear();
    let month = now.getMonth(); // 0-11

    // Если день списания в этом месяце уже прошёл — берём следующий месяц.
    if (now.getDate() > billing_day) {
      month += 1;
      if (month > 11) { month = 0; year += 1; } // перескок через декабрь
    }

    // Подстраховка для коротких месяцев: день 31 в апреле -> 30, и т.д.
    // new Date(year, month+1, 0) даёт последний день месяца.
    const days_in_month = new Date(year, month + 1, 0).getDate();
    const day = Math.min(billing_day, days_in_month);

    return `подписка до ${day} ${months_ru[month]}`;
  };

  // ---- Сборка одного сегмента лимита (бар + процент + опц. сброс) ----
  // window     — объект five_hour / seven_day из JSON.
  // label      — подпись ("5h" / "7d").
  // reset_mode — "time" | "date" | null (показывать ли время сброса).
  const build_segment = (window, label, reset_mode = null) => {
    if (window == null) return "";
    const pct = window.used_percentage;

    // Защита от бага: в начале сессии тут иногда лежит epoch-таймстамп.
    // Значение вне 0-100 = данных ещё нет.
    if (pct == null || pct < 0 || pct > 100) return "";

    const rounded = Math.round(pct);

    // Цвет по порогам: <50 зелёный, 50-80 жёлтый, >80 красный.
    let color = green;
    if (rounded >= 80) color = red;
    else if (rounded >= 50) color = yellow;

    // Бар на 10 ячеек: ▓ заполнено, ░ пусто.
    const bar_width = 10;
    const filled = Math.floor((rounded * bar_width) / 100);
    const bar = "▓".repeat(filled) + "░".repeat(bar_width - filled);

    let segment = `${label} ${color}${bar}${reset} ${rounded}%`;

    if (reset_mode) {
      const reset_info = format_reset(window.resets_at, reset_mode);
      if (reset_info) segment += ` ${dim}${reset_info}${reset}`;
    }
    return segment;
  };

  // Собираем сегменты лимитов, пустые отбрасываем.
  const segments = [
    build_segment(data.rate_limits?.five_hour, "5h", "time"), // часы + отсчёт
    build_segment(data.rate_limits?.seven_day, "7d", "date"), // дата словами
  ].filter(Boolean);

  // Подписка — отдельный блок, приглушённым цветом.
  const sub = `${dim}${format_subscription()}${reset}`;

  // Финальная строка: модель + лимиты (если есть) + подписка.
  const main = segments.length > 0
      ? `[${model_name}] ${segments.join(" | ")}`
      : `[${model_name}]`;

  console.log(`${main} | ${sub}`);
});
