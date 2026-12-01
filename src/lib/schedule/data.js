/**
 * Schedule data for La Cañada High School, 2026-27.
 *
 * The bell times come from the school's published bell schedule. Every literal
 * below was EXTRACTED verbatim from the pre-SvelteKit app and was proven
 * deep-equal to it when the app moved (the script that did that is no longer in
 * the repo) — never retyped. A typo here ships a wrong bell time to every
 * student, so edit with care and re-run `npm test`, which pins the bell times
 * that matter.
 */

export const SCHEDULE = {
	version: 43,
	timezone: 'America/Los_Angeles',
	defaults: {
		0: 'NONE',
		1: 'REGULAR',
		2: 'REGULAR',
		3: 'BLOCK_ODD',
		4: 'BLOCK_EVEN',
		5: 'REGULAR',
		6: 'NONE'
	},
	customWeeks: {
		BLOCK_SWITCH: {
			0: 'NONE',
			1: 'REGULAR',
			2: 'REGULAR',
			3: 'BLOCK_EVEN',
			4: 'BLOCK_ODD',
			5: 'REGULAR',
			6: 'NONE'
		},
		CAASPP_WEEK: {
			0: 'NONE',
			1: 'CAASPP_REVERSE_ODD',
			2: 'CAASPP_REVERSE_EVEN',
			3: 'CAASPP_NORMAL_ODD',
			4: 'CAASPP_NORMAL_EVEN',
			5: 'REGULAR',
			6: 'NONE'
		}
	},
	overrides: {
		all: {
			'08/13/2026': 'REGULAR',
			'08/19/2026': 'REGULAR',
			'08/20/2026': 'REGULAR',
			'09/04/2026': 'MINIMUM',
			'09/07/2026': 'NONE',
			'10/19/2026': 'NONE',
			'11/10/2026': 'BLOCK_ODD',
			'11/11/2026': 'NONE',
			'11/18/2026': 'BLOCK_EVEN',
			'11/19/2026': 'BLOCK_ODD',
			'12/02/2026': 'BLOCK_EVEN',
			'12/03/2026': 'BLOCK_ODD',
			'12/09/2026': 'REGULAR',
			'12/10/2026': 'REGULAR',
			'12/16/2026': 'FINALS',
			'12/17/2026': 'FINALS',
			'12/18/2026': 'FINALS',
			'01/04/2027': 'NONE',
			'01/18/2027': 'NONE',
			'01/22/2027': 'ASSEMBLY',
			'02/12/2027': 'NONE',
			'02/15/2027': 'NONE',
			'03/05/2027': 'ASSEMBLY',
			'04/05/2027': 'NONE',
			'04/09/2027': 'MINIMUM',
			'04/12/2027': 'BLOCK_ODD',
			'04/13/2027': 'BLOCK_EVEN',
			'05/26/2027': 'REGULAR',
			'05/27/2027': 'REGULAR',
			'05/28/2027': 'ASSEMBLY',
			'05/31/2027': 'NONE',
			'06/01/2027': 'FINALS',
			'06/02/2027': 'FINALS',
			'06/03/2027': 'FINALS'
		}
	},
	dateRanges: {
		breaks: {
			SUMMER_BREAK: ['06/05/2026', '08/12/2026'],
			FALL_BREAK: ['11/23/2026', '11/27/2026'],
			WINTER_BREAK: ['12/21/2026', '01/01/2027'],
			SPRING_BREAK: ['03/29/2027', '04/02/2027'],
			SUMMER_BREAK_2027: ['06/05/2027', '08/11/2027']
		},
		customWeeks: { BLOCK_SWITCH: ['01/06/2027', '02/16/2027'] }
	},
	gradeLevels: {
		middleSchool: {
			REGULAR: {
				PERIOD_0: ['07:28 AM', '08:24 AM'],
				PERIOD_1: ['08:30 AM', '09:26 AM'],
				PERIOD_2: ['09:32 AM', '10:29 AM'],
				BREAK: ['10:29 AM', '10:39 AM'],
				PERIOD_3: ['10:44 AM', '11:40 AM'],
				LUNCH: ['11:40 AM', '12:10 PM'],
				PERIOD_4: ['12:15 PM', '01:11 PM'],
				PERIOD_5: ['01:17 PM', '02:13 PM'],
				PERIOD_6: ['02:19 PM', '03:15 PM']
			},
			BLOCK_ODD: {
				PERIOD_0: ['07:28 AM', '08:24 AM'],
				PERIOD_1: ['08:30 AM', '10:14 AM'],
				BREAK: ['10:14 AM', '10:24 AM'],
				PERIOD_3: ['10:29 AM', '12:13 PM'],
				LUNCH: ['12:13 PM', '12:43 PM'],
				ADVISORY: ['12:48 PM', '01:23 PM'],
				PERIOD_5: ['01:29 PM', '03:13 PM']
			},
			BLOCK_EVEN: {
				PERIOD_0: ['07:28 AM', '08:24 AM'],
				PERIOD_2: ['08:30 AM', '10:14 AM'],
				BREAK: ['10:14 AM', '10:24 AM'],
				PERIOD_4: ['10:29 AM', '12:13 PM'],
				LUNCH: ['12:13 PM', '12:43 PM'],
				ADVISORY: ['12:48 PM', '01:23 PM'],
				PERIOD_6: ['01:29 PM', '03:13 PM']
			},
			ASSEMBLY: {
				PERIOD_0: ['07:27 AM', '08:15 AM'],
				PERIOD_1: ['08:30 AM', '09:18 AM'],
				PERIOD_2_OR_ASSEMBLY_8: ['09:24 AM', '10:12 AM'],
				PERIOD_2_OR_ASSEMBLY_7: ['10:12 AM', '11:00 AM'],
				BREAK: ['11:00 AM', '11:09 AM'],
				PERIOD_3: ['11:15 AM', '12:03 PM'],
				LUNCH: ['12:03 PM', '12:33 PM'],
				PERIOD_4: ['12:39 PM', '01:27 PM'],
				PERIOD_5: ['01:33 PM', '02:21 PM'],
				PERIOD_6: ['02:27 PM', '03:15 PM']
			},
			MINIMUM: {
				PERIOD_0: ['07:45 AM', '08:23 AM'],
				PERIOD_1: ['08:30 AM', '09:08 AM'],
				PERIOD_2: ['09:15 AM', '09:53 AM'],
				PERIOD_3: ['10:00 AM', '10:38 AM'],
				BREAK: ['10:38 AM', '10:48 AM'],
				PERIOD_4: ['10:55 AM', '11:33 AM'],
				PERIOD_5: ['11:40 AM', '12:18 PM'],
				PERIOD_6: ['12:25 PM', '01:03 PM']
			},
			FINALS: {
				FINALS_AM: ['08:30 AM', '10:35 AM'],
				BREAK: ['10:35 AM', '11:00 AM'],
				FINALS_PM: ['11:00 AM', '01:03 PM']
			}
		},
		highSchool: {
			REGULAR: {
				PERIOD_0: ['07:28 AM', '08:24 AM'],
				PERIOD_1: ['08:30 AM', '09:26 AM'],
				PERIOD_2: ['09:32 AM', '10:29 AM'],
				BREAK: ['10:29 AM', '10:39 AM'],
				PERIOD_3: ['10:44 AM', '11:40 AM'],
				PERIOD_4: ['11:46 AM', '12:42 PM'],
				LUNCH: ['12:42 PM', '01:12 PM'],
				PERIOD_5: ['01:17 PM', '02:13 PM'],
				PERIOD_6: ['02:19 PM', '03:15 PM']
			},
			BLOCK_ODD: {
				PERIOD_0: ['07:28 AM', '08:24 AM'],
				PERIOD_1: ['08:30 AM', '10:14 AM'],
				BREAK: ['10:14 AM', '10:24 AM'],
				PERIOD_3: ['10:29 AM', '12:13 PM'],
				ADVISORY: ['12:19 PM', '12:54 PM'],
				LUNCH: ['12:54 PM', '01:24 PM'],
				PERIOD_5: ['01:29 PM', '03:13 PM']
			},
			BLOCK_EVEN: {
				PERIOD_0: ['07:28 AM', '08:24 AM'],
				PERIOD_2: ['08:30 AM', '10:14 AM'],
				BREAK: ['10:14 AM', '10:24 AM'],
				PERIOD_4: ['10:29 AM', '12:13 PM'],
				ADVISORY: ['12:19 PM', '12:54 PM'],
				LUNCH: ['12:54 PM', '01:24 PM'],
				PERIOD_6: ['01:29 PM', '03:13 PM']
			},
			ASSEMBLY: {
				PERIOD_0: ['07:27 AM', '08:15 AM'],
				PERIOD_1: ['08:30 AM', '09:18 AM'],
				PERIOD_2: ['09:24 AM', '10:12 AM'],
				ASSEMBLY: ['10:12 AM', '11:00 AM'],
				BREAK: ['11:00 AM', '11:09 AM'],
				PERIOD_3: ['11:15 AM', '12:03 PM'],
				PERIOD_4: ['12:09 PM', '12:57 PM'],
				LUNCH: ['12:57 PM', '01:27 PM'],
				PERIOD_5: ['01:33 PM', '02:21 PM'],
				PERIOD_6: ['02:27 PM', '03:15 PM']
			},
			MINIMUM: {
				PERIOD_0: ['07:45 AM', '08:23 AM'],
				PERIOD_1: ['08:30 AM', '09:08 AM'],
				PERIOD_2: ['09:15 AM', '09:53 AM'],
				PERIOD_3: ['10:00 AM', '10:38 AM'],
				BREAK: ['10:38 AM', '10:48 AM'],
				PERIOD_4: ['10:55 AM', '11:33 AM'],
				PERIOD_5: ['11:40 AM', '12:18 PM'],
				PERIOD_6: ['12:25 PM', '01:03 PM']
			},
			FINALS: {
				FINALS_AM: ['08:30 AM', '10:35 AM'],
				BREAK: ['10:35 AM', '11:00 AM'],
				FINALS_PM: ['11:00 AM', '01:03 PM']
			},
			CAASPP_NORMAL_EVEN: {
				PERIOD_0: ['07:28 AM', '08:24 AM'],
				PERIOD_2: ['08:30 AM', '10:14 AM'],
				BREAK: ['10:14 AM', '10:24 AM'],
				PERIOD_4: ['10:29 AM', '12:54 PM'],
				LUNCH: ['12:54 PM', '01:24 PM'],
				PERIOD_6: ['01:29 PM', '03:13 PM']
			},
			CAASPP_NORMAL_ODD: {
				PERIOD_0: ['07:28 AM', '08:24 AM'],
				PERIOD_1: ['08:30 AM', '10:14 AM'],
				BREAK: ['10:14 AM', '10:24 AM'],
				PERIOD_3: ['10:29 AM', '12:54 PM'],
				LUNCH: ['12:54 PM', '01:24 PM'],
				PERIOD_5: ['01:29 PM', '03:13 PM']
			},
			CAASPP_REVERSE_EVEN: {
				PERIOD_0: ['07:28 AM', '08:24 AM'],
				PERIOD_4: ['08:30 AM', '10:14 AM'],
				BREAK: ['10:14 AM', '10:24 AM'],
				PERIOD_2: ['10:29 AM', '12:54 PM'],
				LUNCH: ['12:54 PM', '01:24 PM'],
				PERIOD_6: ['01:29 PM', '03:13 PM']
			},
			CAASPP_REVERSE_ODD: {
				PERIOD_0: ['07:28 AM', '08:24 AM'],
				PERIOD_3: ['08:30 AM', '10:14 AM'],
				BREAK: ['10:14 AM', '10:24 AM'],
				PERIOD_1: ['10:29 AM', '12:54 PM'],
				LUNCH: ['12:54 PM', '01:24 PM'],
				PERIOD_5: ['01:29 PM', '03:13 PM']
			}
		}
	}
};

export const LUNCH_PATTERNS = {
	REGULAR: {
		early: {
			PERIOD_3: ['10:44 AM', '11:40 AM'],
			LUNCH: ['11:40 AM', '12:10 PM'],
			PERIOD_4: ['12:15 PM', '01:11 PM']
		},
		late: {
			PERIOD_3: ['10:44 AM', '11:40 AM'],
			PERIOD_4: ['11:46 AM', '12:42 PM'],
			LUNCH: ['12:42 PM', '01:12 PM']
		}
	},
	ASSEMBLY: {
		early: {
			PERIOD_3: ['11:15 AM', '12:03 PM'],
			LUNCH: ['12:03 PM', '12:33 PM'],
			PERIOD_4: ['12:39 PM', '01:27 PM']
		},
		late: {
			PERIOD_3: ['11:15 AM', '12:03 PM'],
			PERIOD_4: ['12:09 PM', '12:57 PM'],
			LUNCH: ['12:57 PM', '01:27 PM']
		}
	}
};

export const EVENTS_FALLBACK = {
	'05/25/2026': ['Memorial Day — No School'],
	'05/29/2026': ['Senior Awards Assembly'],
	'06/04/2026': ['Last Day of School — Minimum Day'],
	'06/05/2026': ['Graduation']
};

export const SCHEDULE_LABELS = {
	REGULAR: 'Regular',
	BLOCK_ODD: 'Block (odd)',
	BLOCK_EVEN: 'Block (even)',
	ASSEMBLY: 'Assembly',
	MINIMUM: 'Minimum Day',
	FINALS: 'Finals Week',
	NONE: 'No School',
	CAASPP_NORMAL_ODD: 'CAASPP (odd)',
	CAASPP_NORMAL_EVEN: 'CAASPP (even)',
	CAASPP_REVERSE_ODD: 'CAASPP rev (odd)',
	CAASPP_REVERSE_EVEN: 'CAASPP rev (even)',
	SUMMER_BREAK: 'Summer Break',
	SUMMER_BREAK_2027: 'Summer Break',
	FALL_BREAK: 'Fall Break',
	WINTER_BREAK: 'Winter Break',
	SPRING_BREAK: 'Spring Break'
};

export const PERIOD_LABELS = {
	PERIOD_0: 'Period 0',
	PERIOD_1: 'Period 1',
	PERIOD_2: 'Period 2',
	PERIOD_3: 'Period 3',
	PERIOD_4: 'Period 4',
	PERIOD_5: 'Period 5',
	PERIOD_6: 'Period 6',
	BREAK: 'Break',
	LUNCH: 'Lunch',
	ADVISORY: 'Advisory',
	ASSEMBLY: 'Assembly',
	FINALS_AM: 'Morning Final',
	FINALS_PM: 'Afternoon Final',
	PERIOD_2_OR_ASSEMBLY_7: 'Period 2 / Assembly',
	PERIOD_2_OR_ASSEMBLY_8: 'Period 2 / Assembly',
	BEFORE_SCHOOL: 'Before school',
	AFTER_SCHOOL: 'After school',
	NONE: 'No school'
};

export const PERIOD_COLORS = {
	PERIOD_0: 'var(--blk-0)',
	PERIOD_1: 'var(--blk-1)',
	PERIOD_2: 'var(--blk-2)',
	PERIOD_3: 'var(--blk-3)',
	PERIOD_4: 'var(--blk-4)',
	PERIOD_5: 'var(--blk-5)',
	PERIOD_6: 'var(--blk-6)',
	PERIOD_2_OR_ASSEMBLY_7: 'var(--blk-2)',
	PERIOD_2_OR_ASSEMBLY_8: 'var(--blk-2)',
	FINALS_AM: 'var(--blk-1)',
	FINALS_PM: 'var(--blk-5)',
	ADVISORY: 'var(--blk-advisory)',
	ASSEMBLY: 'var(--blk-0)',
	BREAK: 'var(--blk-break)',
	LUNCH: 'var(--blk-lunch)'
};

export const SCHEDTYPE_COLORS = {
	REGULAR: 'var(--blk-1)',
	BLOCK_ODD: 'var(--blk-6)',
	BLOCK_EVEN: 'var(--blk-0)',
	ASSEMBLY: 'var(--blk-advisory)',
	MINIMUM: 'var(--blk-4)',
	FINALS: 'var(--lchs-cardinal)',
	CAASPP_NORMAL_ODD: 'var(--blk-2)',
	CAASPP_NORMAL_EVEN: 'var(--blk-2)',
	CAASPP_REVERSE_ODD: 'var(--blk-2)',
	CAASPP_REVERSE_EVEN: 'var(--blk-2)',
	NONE: 'var(--blk-none)',
	SUMMER_BREAK: 'var(--blk-none)',
	SUMMER_BREAK_2027: 'var(--blk-none)',
	FALL_BREAK: 'var(--blk-none)',
	WINTER_BREAK: 'var(--blk-none)',
	SPRING_BREAK: 'var(--blk-none)'
};

export const ACCENTS_DARK = { spartan: '#e8637c', indigo: '#7d7bff', teal: '#22d3d8' };

export const ACCENTS = {
	blue: '#0071e3',
	indigo: '#5e5ce6',
	purple: '#af52de',
	teal: '#0fb5ba',
	green: '#34c759',
	orange: '#ff9500',
	pink: '#ff375f',
	spartan: '#9e0426'
};

export const DEFAULT_SETTINGS = {
	grade: 'highSchool',
	showP0: false,
	h24: false,
	appearance: 'system',
	lunchSlot: 'auto',
	nav: 'top',
	accent: 'blue',
	notify: false,
	notifyMin: '5'
};
