/*
 * The page's own script. scripts/build-bridge.mjs puts carry.js in front of it and wraps both in one function, so
 * `destination` and the rest are in scope here. No comment in this file may sit after code on the same line: the build
 * strips comments with a plain rule and fails if one is left over.
 *
 * It never writes or deletes anything in this address's storage, never makes a request and never sets a cookie. The only
 * thing it does with what it reads is put it in the new address, after the "#".
 */
/* global destination, __NEW_ORIGIN_JSON__ */
var NEW_ORIGIN = __NEW_ORIGIN_JSON__;

function byId(id) {
	return document.getElementById(id);
}

function isInstalled() {
	try {
		if (navigator.standalone === true) return true;
		var modes = ['standalone', 'minimal-ui', 'fullscreen'];
		for (var i = 0; i < modes.length; i++) {
			if (window.matchMedia('(display-mode: ' + modes[i] + ')').matches) return true;
		}
	} catch {
		return false;
	}
	return false;
}

function readOnlyStorage() {
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

function copyWithClipboardApi(text) {
	if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
		return navigator.clipboard.writeText(text);
	}
	return Promise.reject(new Error('no clipboard api'));
}

function copyWithSelection(text) {
	var before = document.activeElement;
	var area = document.createElement('textarea');
	area.value = text;
	area.setAttribute('readonly', '');
	area.setAttribute('aria-hidden', 'true');
	area.style.position = 'fixed';
	area.style.top = '0';
	area.style.left = '0';
	area.style.opacity = '0';
	document.body.appendChild(area);
	area.focus();
	area.select();
	area.setSelectionRange(0, text.length);
	var ok;
	try {
		ok = document.execCommand('copy');
	} catch {
		ok = false;
	}
	document.body.removeChild(area);
	// The temporary field took the focus: give it back, so a keyboard user is not dropped at the top of the page.
	if (before && typeof before.focus === 'function') before.focus();
	return ok ? Promise.resolve() : Promise.reject(new Error('copy refused'));
}

function showMoved(to) {
	byId('going').hidden = true;
	byId('moved').hidden = false;
	byId('open').href = to;
	var status = byId('status');
	var manual = byId('manual');
	var timer = 0;
	function say(text) {
		status.textContent = '';
		window.clearTimeout(timer);
		timer = window.setTimeout(function () {
			status.textContent = text;
		}, 40);
	}
	byId('copy').addEventListener('click', function () {
		copyWithClipboardApi(to)
			.catch(function () {
				return copyWithSelection(to);
			})
			.then(
				function () {
					manual.hidden = true;
					say('Link copied. Paste it into your browser.');
				},
				function () {
					manual.value = to;
					manual.hidden = false;
					manual.focus();
					manual.select();
					say('Select the link and copy it.');
				}
			);
	});
}

var destinationUrl = destination(NEW_ORIGIN, window.location, readOnlyStorage());
byId('go').href = destinationUrl;

if (isInstalled()) {
	showMoved(destinationUrl);
} else {
	window.location.replace(destinationUrl);
}
