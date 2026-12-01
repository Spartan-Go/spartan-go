/**
 * The usage-counts schema, shared by the phone (src/lib/state/stats.svelte.js) and the server
 * (src/lib/server/stats.js), so the two can never disagree about what a ping may hold. Pure: no storage, no
 * network, no clock besides the one `laDate` is handed. docs/privacy.md and the Settings dialog describe exactly
 * this; src/lib/stats/privacy.js holds their words.
 */
import { ACCENTS } from '#lib/schedule/data.js';

/** The five ways a question in Ask can end. Counters only, never the question. */
export const ASK_KEYS = /** @type {const} */ (['instant', 'ai', 'device', 'offline', 'none']);

/** The only values a ping may carry for each enum field. */
export const ENUMS = {
	band: ['78', '912'],
	lunch: ['auto', 'early', 'late'],
	nav: ['top', 'side'],
	theme: ['system', 'light', 'dark'],
	/** The accent keys the app has (Settings → Appearance), read from the app so they cannot drift. */
	accent: Object.keys(ACCENTS)
};
/** The yes/no fields of a ping. */
export const BOOL_KEYS = ['first', 'p0', 'h24', 'wallpaper', 'notify', 'ondevice'];
/** Every key a ping may have. Anything else is refused. */
export const PING_KEYS = ['v', ...BOOL_KEYS, ...Object.keys(ENUMS), 'asks', 'classes', 'teachers'];

/** A ping is tiny. Anything bigger is not one. */
export const MAX_BODY_BYTES = 2048;
/** One phone can have at most this many questions in one ping: bigger counts are cut to it. */
export const MAX_ASK = 999;
/** Class and teacher names in one ping. A student has 7 periods at most. */
export const MAX_NAMES = 12;
/** A longer string is a sentence, not a class or a teacher. */
export const MAX_NAME_CHARS = 40;
/** A name shows on the dashboard only when at least this many students share it. */
export const K_THRESHOLD = 5;
/** Daily counters older than this many days are deleted. */
export const RETENTION_DAYS = 400;
/** The school's clock: a "day" for the counters is a Los Angeles day. */
export const TIMEZONE = 'America/Los_Angeles';

/** The app version a ping carries: digits and dots only, such as "2.2". */
export const VERSION_RE = /^\d{1,3}(\.\d{1,3}){0,2}$/;

/**
 * A date as YYYY-MM-DD on the Los Angeles clock.
 * @param {Date} [date]
 */
export function laDate(date = new Date()) {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: TIMEZONE,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(date);
	/** @param {string} t */
	const get = (t) => parts.find((p) => p.type === t)?.value ?? '';
	return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Move a YYYY-MM-DD date by whole days. Calendar arithmetic only, so it has no time zone to get wrong.
 * @param {string} ymd @param {number} days
 */
export function shiftDate(ymd, days) {
	const [y, m, d] = ymd.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** @param {string} s */
export const isDateKey = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

// ---------------------------------------------------------------------------------------------------------------
// Class and teacher names (opt-in). Normalised the same way on the phone and on the server. A class name is kept
// ONLY when every word in it is a school word (an allowlist), and a teacher name only when it is a title and a
// surname or a single surname. Everything else is DROPPED, never stored: when in doubt, a name is dropped, and a
// lost class name costs nothing.
// ---------------------------------------------------------------------------------------------------------------

/** A teacher is "mr smith", so a leading title is what tells a teacher from a student's full name. */
const TITLES = new Set([
	'mr',
	'mrs',
	'ms',
	'miss',
	'mx',
	'dr',
	'prof',
	'professor',
	'coach',
	'sr',
	'sra',
	'senor',
	'senora',
	'madame',
	'monsieur'
]);

/** @param {string} list @returns {Set<string>} */
const words = (list) => new Set(list.split(/\s+/).filter(Boolean));

/**
 * School words. A class name has to contain at least one of these, and every other word in it has to be one of
 * these, a MODIFIER or a FILLER. A name made of anything else, such as a person's name, is dropped.
 */
const SUBJECT_WORDS = words(
	'precalculus calculus calc algebra geometry trig trigonometry stats statistics math maths mathematics ' +
		'science sciences sci biology bio chemistry chem physics anatomy physiology environmental earth marine ' +
		'ecology astronomy geology forensics history hist world us european american government gov civics ' +
		'economics econ psychology psych sociology geography humanities core english eng ela literature lit ' +
		'writing composition journalism yearbook newspaper speech debate drama theater theatre spanish french ' +
		'chinese mandarin japanese korean latin german italian arabic armenian russian hebrew language languages ' +
		'lang español francais français deutsch art arts ceramics sculpture drawing painting photography design ' +
		'film video media broadcast animation music band orchestra choir chorus jazz guitar piano strings dance ' +
		'pe fitness health wellness sports team athletics advisory homeroom study studies hall elective ' +
		'exploratory wheel computer comp computing programming coding robotics engineering woodshop shop ' +
		'culinary cooking foods leadership ethnic seminar lab stem steam tech technology digital creative ' +
		'reading tutorial academy avid esl ell asb service peer counseling library office aide lunch survival ' +
		'skills topics womens gender law mock trial model united nations usa apush apes csp csa'
);

/** Words that describe a class but are not a subject: a class cannot be made of these alone. */
const MODIFIERS = words(
	'ap honors honor cp ib gt pre advanced regular intro introduction principles accelerated integrated ' +
		'applied general modern ancient linear discrete club'
);

/** Words that are fine next to a school word but are not one: connectors, levels and part letters. */
const FILLER = words(
	'and of the to for in with a b c d e i ii iii iv v bc ab period pd per block section class sat act'
);

/** A level or part such as "1", "12" or "2a". */
const LEVEL = /^\d{1,2}[a-d]?$/;

/**
 * Common first names, lowercase. A teacher written as one untitled word that is also a common first name
 * ("emma") could be a classmate, so it is dropped. Not exhaustive on purpose: a name only appears on the
 * dashboard when at least 5 students share it, which is the protection that does not depend on this list.
 */
const FIRST_NAMES = words(
	'aaron abigail adam adrian aiden alex alexander alexandra alexis alice alicia allison alyssa amanda amber ' +
		'amelia amy andrea andrew angela anna anthony ariana ashley audrey ava avery benjamin bella blake brandon ' +
		'brian brianna brooke caleb cameron carlos caroline charles charlotte chloe christian christopher claire ' +
		'cole connor daniel david diana diego dylan eli elijah elizabeth ella ellie emily emma eric erica ethan ' +
		'eva evan evelyn gabriel gabriella george hailey hannah harper henry hudson isaac isabella isabelle jack ' +
		'jackson jacob jade james jasmine jason jayden jeffrey jennifer jenny jeremy jessica joel john jonathan ' +
		'jordan jose joseph joshua julia julian justin katherine kayla kevin kyle lauren layla leah leo liam lily ' +
		'lincoln logan lucas lucy luke madison maria mason matthew maya megan mia michael michelle mila natalie ' +
		'nathan nicholas nicole noah olivia owen paige patrick paul peter rachel rebecca riley robert ryan ' +
		'samantha samuel sarah scarlett sean sebastian sofia sophia sophie stella stephanie steven taylor thomas ' +
		'tiffany timothy tyler victoria vincent violet william wyatt xavier zachary zoe zoey ' +
		'andy angel anya ara aram arev armen arin arman arthur ashton bryan carter catherine christina cindy ' +
		'daisy danielle derek edward elena eleanor elise emilia esther felix fiona gavin grace gregory hazel ' +
		'helen ian ivan ivy jane janet jared jesse jonah joy julie karen kate katie kelly kimberly kristen ' +
		'laura leila leon lillian lisa lucia luna marcus mark martin mary melissa mina nina oliver oscar ' +
		'penelope phoebe quinn rose ruby sabrina sam sara serena shawn simon sky spencer sydney theo tim tina ' +
		'tom tony trevor vanessa vivian walter wendy yuki yuna zane ' +
		'minjun seojun jiwoo hana haruto kenji sakura wei ming jun lin chen kai ravi priya arjun anika'
);

/** What students type when they have no teacher to name. */
const NO_ANSWER = words('tbd tba none na unknown staff teacher idk');

/** The most words a class name may have. */
export const MAX_CLASS_WORDS = 6;

/**
 * A class or teacher name, normalised for counting, or null when it must be dropped.
 *
 * Normalised: Unicode NFKC, lowercase, letters and digits kept, every other character (dots, hyphens, slashes,
 * brackets and so on) turned into a space, apostrophes removed, "&" read as "and", dots between single letters
 * joined ("u.s." is "us"), spaces collapsed and trimmed, at most 40 characters.
 *
 * Dropped (null), whatever the kind: not a string; an "@" (an email); "http", "://", "www" or a web address;
 * 6 or more digits (a phone number or an id); fewer than 2 letters; more than 40 characters after cleaning.
 *
 * A CLASS is kept only when every word is a school word, a modifier such as "ap" or "honors", a filler such as
 * "and", or a level such as "2" or "1a", with at least one school word and at most 6 words. "spanish 3" and "ap computer science principles"
 * pass. "emma johnson", "emma.johnson", "emmajohnson", "my crush is jane" and "mia rodriguez period 3" do not,
 * because "emma", "johnson", "my" and the rest are not school words.
 *
 * A TEACHER is kept only as a title and one to three plain words ("mr smith", "mrs de la cruz") or as one plain
 * word that is not a common first name ("smith"). Two or more words with no title look like a student's full
 * name and are dropped, and so are digits, "tbd" and "none".
 * @param {unknown} raw
 * @param {'class'|'teacher'} [kind]
 * @returns {string | null}
 */
export function normaliseName(raw, kind = 'class') {
	if (typeof raw !== 'string' || raw.length > 200) return null;
	let s = raw.normalize('NFKC').toLowerCase().trim();
	// Checked BEFORE the characters are cleaned, while "@", "://" and "www." are still there to be seen.
	if (s.includes('@')) return null;
	if (/https?|ftp:|:\/\/|www|\bdot com\b/.test(s)) return null;
	if (
		/\.(com|net|org|edu|gov|io|co|us|me|app|dev|xyz|info|ly|tv|ai|ca|uk|gg|be|gl|ru|cn)(\b|\/)/.test(
			s
		)
	)
		return null;
	if ((s.match(/\p{Nd}/gu) ?? []).length >= 6) return null;

	s = s
		.replace(/[‘’‛ʼ`´']/g, '') // o'brien -> obrien, women's -> womens
		.replace(/&/g, ' and ');
	// Dots between single letters join them: u.s.a. -> usa. Every other dot is just a space.
	for (let i = 0; i < 3; i++)
		s = s.replace(/(?<![\p{L}\p{N}])(\p{L})\.(?=\p{L}(?![\p{L}\p{N}]))/gu, '$1');
	s = s
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (s.length < 2 || s.length > MAX_NAME_CHARS) return null;
	if ((s.match(/\p{L}/gu) ?? []).length < 2) return null;

	const tokens = s.split(' ');
	if (kind === 'teacher') {
		const titled = TITLES.has(tokens[0]);
		const rest = titled ? tokens.slice(1) : tokens;
		if (rest.length < 1 || rest.length > 3) return null; // just "mr", or a long string
		if (!titled && rest.length !== 1) return null; // "john smith" with no title is a full name
		for (const t of rest) if (!/^\p{L}{1,20}$/u.test(t) || TITLES.has(t)) return null; // no digits, no 2nd title
		if (!titled && (FIRST_NAMES.has(rest[0]) || NO_ANSWER.has(rest[0]))) return null;
		return s;
	}
	if (tokens.length > MAX_CLASS_WORDS) return null;
	let subject = false;
	for (const t of tokens) {
		if (SUBJECT_WORDS.has(t)) subject = true;
		else if (!MODIFIERS.has(t) && !FILLER.has(t) && !LEVEL.test(t)) return null;
	}
	return subject ? s : null;
}
