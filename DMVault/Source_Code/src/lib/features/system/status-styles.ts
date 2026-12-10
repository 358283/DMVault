import type { LatencyLevel, StatusLevel, StorageLevel, VitalRating } from './helpers';

/**
 * Central color mappings for the System Health page - one concept = one
 * palette, so badges/dots/bars across cards never drift apart.
 */

export interface LevelStyles {
	text: string;
	badge: string;
	dot: string;
	bar: string;
}

export const STATUS_LEVEL_STYLES: Record<StatusLevel, LevelStyles> = {
	ok: {
		text: 'text-emerald-600 dark:text-emerald-400',
		badge: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400',
		dot: 'bg-emerald-500',
		bar: 'bg-emerald-500'
	},
	warn: {
		text: 'text-amber-600 dark:text-amber-400',
		badge: 'bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-400',
		dot: 'bg-amber-500',
		bar: 'bg-amber-500'
	},
	bad: {
		text: 'text-destructive',
		badge: 'bg-destructive/10 border-destructive/20 text-destructive',
		dot: 'bg-destructive',
		bar: 'bg-destructive'
	},
	unknown: {
		text: 'text-muted-foreground',
		badge: 'bg-muted border-border text-muted-foreground',
		dot: 'bg-muted-foreground',
		bar: 'bg-muted-foreground'
	}
};

export const LATENCY_LEVELS: Record<LatencyLevel, StatusLevel> = {
	excellent: 'ok',
	good: 'ok',
	fair: 'warn',
	slow: 'bad'
};

export const STORAGE_LEVEL_STYLES: Record<StorageLevel, LevelStyles> = {
	normal: STATUS_LEVEL_STYLES.ok,
	warning: STATUS_LEVEL_STYLES.warn,
	critical: STATUS_LEVEL_STYLES.bad
};

export const VITAL_RATING_STYLES: Record<VitalRating, LevelStyles> = {
	good: STATUS_LEVEL_STYLES.ok,
	ni: STATUS_LEVEL_STYLES.warn,
	poor: STATUS_LEVEL_STYLES.bad,
	unknown: STATUS_LEVEL_STYLES.unknown
};
