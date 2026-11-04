/** Open-tab class reminders. */
import { settings, setSetting, customMeta } from './settings.svelte.js';
import { buildPeriods, nameOf, fmtTime } from '#lib/schedule/engine.js';
import { minutesOfDay, dateKey } from '#lib/schedule/time.js';

const notified = new Set();

/**
 * Android Chrome throws on `new Notification()` — it only allows
 * ServiceWorkerRegistration.showNotification. The old code swallowed that
 * error, so reminders silently never fired on Android (BUG-SET-10).
 * @param {string} title @param {string} body
 */
async function show(title, body) {
	try {
		const reg = await navigator.serviceWorker?.getRegistration();
		if (reg) return await reg.showNotification(title, { body, icon: '/icon.svg' });
	} catch {
		/* fall back to the page API below */
	}
	try {
		new Notification(title, { body });
	} catch {
		/* unsupported — nothing more we can do from a tab */
	}
}

/** @param {boolean} on */
export async function enableNotify(on) {
	if (!on) return setSetting('notify', false);
	if (!('Notification' in window)) {
		alert("This browser doesn't support notifications.");
		return setSetting('notify', false);
	}
	if (Notification.permission === 'denied') {
		alert('Notifications are blocked in your browser settings — enable them for this site first.');
		return setSetting('notify', false);
	}
	if (Notification.permission === 'default') {
		const perm = await Notification.requestPermission();
		if (perm !== 'granted') return setSetting('notify', false);
	}
	setSetting('notify', true);
}

/** Run every tick. @param {import('#lib/schedule/time.js').Parts} p */
export function checkNotifications(p) {
	if (!settings.notify || !('Notification' in window) || Notification.permission !== 'granted')
		return;
	const { periods } = buildPeriods(p.y, p.m, p.d);
	const nowMin = minutesOfDay(p);
	const lead = +settings.notifyMin || 5;
	const dk = dateKey(p.y, p.m, p.d);
	for (const per of periods) {
		if (per.passing) continue;
		const key = dk + '|' + per.key;
		if (nowMin >= per.start - lead && nowMin < per.start && !notified.has(key)) {
			const room = customMeta[per.key]?.room ? ' · ' + customMeta[per.key].room : '';
			show(nameOf(per) + ' in ' + lead + ' min', 'Starts ' + fmtTime(per.start) + room);
			notified.add(key);
		}
	}
}
