const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EDITABLE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function pad(value) {
    return String(value).padStart(2, "0");
}

function dateParts(epoch, utc) {
    const date = new Date(epoch * 1000);
    if (utc) {
        return {
            weekday: date.getUTCDay(), year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
            hours: date.getUTCHours(), minutes: date.getUTCMinutes(), seconds: date.getUTCSeconds(),
        };
    }
    return {
        weekday: date.getDay(), year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(),
        hours: date.getHours(), minutes: date.getMinutes(), seconds: date.getSeconds(),
    };
}

// Seconds only when they are not zero: the published times are minute-aligned.
function formatDateTime(parts) {
    const seconds = (parts.seconds !== 0) ? `:${pad(parts.seconds)}` : "";
    return `${parts.year}-${pad(parts.month)}-${pad(parts.day)} ${pad(parts.hours)}:${pad(parts.minutes)}${seconds}`;
}

function formatLocal(epoch) {
    const parts = dateParts(epoch, false);
    return `${WEEKDAYS[parts.weekday]} ${formatDateTime(parts)}`;
}

function formatUtc(epoch) {
    const parts = dateParts(epoch, true);
    return `${WEEKDAYS[parts.weekday]} ${formatDateTime(parts)}`;
}

function formatEditable(epoch) {
    return formatDateTime(dateParts(epoch, false));
}

function formatRelative(epoch, now) {
    const distance = Math.abs(epoch - now);
    if (distance < MINUTE) {
        return "now";
    }
    const units = [
        [Math.floor(distance / DAY), "d"],
        [Math.floor((distance % DAY) / HOUR), "h"],
        [Math.floor((distance % HOUR) / MINUTE), "min"],
    ];
    const firstUnit = units.findIndex(([amount]) => amount > 0);
    const shown = units.slice(firstUnit, firstUnit + 2).filter(([amount]) => amount > 0);
    const text = shown.map(([amount, unit]) => `${amount} ${unit}`).join(" ");
    return (epoch > now) ? `in ${text}` : `${text} ago`;
}

// Local "YYYY-MM-DD HH:MM[:SS]" to epoch seconds, or null when it is not a real local time (bad day, DST gap).
function parseEditable(text) {
    const match = EDITABLE_PATTERN.exec(text.trim());
    if (match === null) {
        return null;
    }
    const [year, month, day, hours, minutes] = match.slice(1, 6).map(Number);
    const seconds = (match[6] !== undefined) ? Number(match[6]) : 0;
    const date = new Date(year, month - 1, day, hours, minutes, seconds);
    const roundTrip = (date.getFullYear() === year) && (date.getMonth() === (month - 1)) && (date.getDate() === day)
        && (date.getHours() === hours) && (date.getMinutes() === minutes) && (date.getSeconds() === seconds);
    return roundTrip ? Math.floor(date.getTime() / 1000) : null;
}

module.exports = { formatLocal, formatUtc, formatEditable, formatRelative, parseEditable, HOUR, DAY };
