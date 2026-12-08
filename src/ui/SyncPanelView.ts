import { t } from '../i18n';
import { ItemView, WorkspaceLeaf, setIcon } from 'obsidian';
import {
	ActivityEntry,
	ActivityKind,
	PHASE_VERB,
	PushCountdown,
	SyncProgress,
	SyncStateData,
	SyncStatus,
	countdownFraction,
	progressPercent,
} from '../types';
import { ULTISYNC_ICON } from './icons';

export const SYNC_PANEL_VIEW_TYPE = 'ultisync-panel';

/** What the panel needs from the plugin. */
export interface PanelHost {
	getStatus(): { status: SyncStatus; detail?: string };
	getState(): SyncStateData;
	getActivity(): ActivityEntry[];
	/** Read on a timer rather than pushed, so the bar and the ring can move
	 *  without rebuilding the panel underneath them. */
	getProgress(): SyncProgress | null;
	getPushCountdown(): PushCountdown | null;
	openConflicts(): void;
	openSettings(): void;
}

const STATUS_COPY: Record<SyncStatus, { label: string; hint: string }> = {
	setup: { label: t('Not set up'), hint: t('No repository connected yet.') },
	off: { label: t('Sync is off'), hint: t('Nothing is being sent or received.') },
	synced: { label: t('Up to date'), hint: t('Everything here matches GitHub.') },
	pending: { label: t('Waiting to push'), hint: t('Local edits are queued for the next push.') },
	syncing: { label: t('Synchronizing'), hint: t('Reconciling both sides.') },
	pulling: { label: t('Pulling'), hint: t('Bringing down changes from GitHub.') },
	pushing: { label: t('Pushing'), hint: t('Sending local changes to GitHub.') },
	conflict: { label: t('Needs attention'), hint: t('A file changed in both places.') },
	error: { label: t('Stopped'), hint: t('Synchronization hit a problem.') },
};

const ACTIVITY_ICON: Record<ActivityKind, string> = {
	push: '↑',
	pull: '↓',
	merge: '⤭',
	conflict: '⚠',
	error: '✕',
	info: '•',
};

function shortAgo(at: number): string {
	const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
	if (seconds < 5) return t('just now');
	if (seconds < 60) return t`${seconds}s ago`;

	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return t`${minutes}m ago`;

	const hours = Math.round(minutes / 60);
	if (hours < 24) return t`${hours}h ago`;

	return t`${Math.round(hours / 24)}d ago`;
}

interface TimeNode {
	el: HTMLElement;
	at: number | null;
}

export class SyncPanelView extends ItemView {
	// Elements whose text is purely "how long ago", paired with the instant they
	// describe. Elapsed time changes with no event to announce it, but rebuilding
	// the panel once a second to say so would throw away the activity list's
	// scroll position every second. So the timer touches only these, and a full
	// rebuild happens when something actually changes.
	private timeNodes: TimeNode[] = [];

	// The moving parts of the status card. Held so a transfer can advance and a
	// countdown drain without a rebuild, for the same reason the times are.
	private donutEl: HTMLElement | null = null;
	private progressEl: HTMLElement | null = null;
	private progressFillEl: HTMLElement | null = null;
	private progressTextEl: HTMLElement | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private host: PanelHost,
	) {
		super(leaf);
	}

	getViewType(): string {
		return SYNC_PANEL_VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'UltiSync';
	}

	getIcon(): string {
		return ULTISYNC_ICON;
	}

	async onOpen(): Promise<void> {
		this.render();
		this.registerInterval(window.setInterval(() => this.tickTimes(), 1000));
	}

	private tickTimes(): void {
		for (const node of this.timeNodes) {
			node.el.setText(node.at === null ? t('never') : shortAgo(node.at));
		}
	}

	render(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass('ultisync-panel');
		this.timeNodes = [];

		const { status, detail } = this.host.getStatus();
		const state = this.host.getState();
		const copy = STATUS_COPY[status];

		const card = root.createDiv({ cls: `ghs-card ghs-status ghs-${status}` });
		const heading = card.createDiv({ cls: 'ghs-status-heading' });
		heading.createSpan({ cls: 'ghs-dot' });
		heading.createSpan({ cls: 'ghs-status-label', text: copy.label });
		this.donutEl = heading.createSpan({ cls: 'ultisync-donut' });

		// Settings belong beside the state they change, not in a row of their
		// own competing with the one action that is ever urgent here.
		const gear = heading.createEl('button', { cls: 'ghs-icon-button' });
		setIcon(gear, 'settings');
		gear.setAttribute('aria-label', t('Open UltiSync settings'));
		gear.setAttribute('title', t('Open UltiSync settings'));
		gear.addEventListener('click', () => this.host.openSettings());
		card.createDiv({ cls: 'ghs-status-detail', text: detail || copy.hint });

		// A first pull of a large vault is minutes of apparently nothing. The
		// bar is the difference between waiting and wondering whether it hung.
		this.progressEl = card.createDiv({ cls: 'ghs-progress' });
		this.progressFillEl = this.progressEl.createDiv({ cls: 'ghs-progress-fill' });
		this.progressTextEl = card.createDiv({ cls: 'ghs-progress-text' });
		this.paintProgress();

		const conflictCount = Object.keys(state.conflicts).length;
		const trackedCount = Object.keys(state.trackedFiles).length;

		const facts = root.createDiv({ cls: 'ghs-card ghs-facts' });
		this.timeFact(facts, t('Last pull'), state.lastSuccessfulPull);
		this.timeFact(facts, t('Last push'), state.lastSuccessfulPush);
		this.fact(facts, t('Files tracked'), String(trackedCount));

		// A reset clears the synced commit before re-pulling, and a push can be
		// mid-flight, so "not linked" is momentarily true while the plugin is
		// plainly working. Prompting someone to set up what they are watching run
		// is worse than saying nothing for a few seconds.
		const busy = status === 'syncing' || status === 'pulling' || status === 'pushing';
		if (!state.lastSyncedCommit && !busy) {
			// The whole card is the affordance: this is the one state where there
			// is exactly one useful thing to do, so it opens settings on click.
			const warn = root.createDiv({ cls: 'ghs-card ghs-warn ghs-setup' });
			warn.setAttribute('role', 'button');
			warn.setAttribute('tabindex', '0');
			warn.setAttribute('aria-label', t('Set up UltiSync'));
			warn.setAttribute('title', t('Set up UltiSync'));
			warn.createDiv({
				cls: 'ghs-warn-text',
				text: t('Not linked to GitHub yet. Click here to set up UltiSync.'),
			});

			const openSettings = (): void => this.host.openSettings();
			warn.addEventListener('click', openSettings);
			warn.addEventListener('keydown', (event) => {
				if (event.key === 'Enter' || event.key === ' ') {
					event.preventDefault();
					openSettings();
				}
			});
		}

		if (conflictCount) {
			const warn = root.createDiv({ cls: 'ghs-card ghs-warn' });
			warn.createDiv({
				cls: 'ghs-warn-text',
				text: t`${conflictCount} file(s) changed in both places and need a decision.`,
			});
			warn.createEl('button', { cls: 'mod-cta ghs-button', text: t('Review conflicts') })
				.addEventListener('click', () => this.host.openConflicts());
		}

		root.createEl('h4', { cls: 'ghs-heading', text: t('Recent activity') });

		const activity = this.host.getActivity();
		if (!activity.length) {
			root.createDiv({ cls: 'ghs-empty', text: t('Nothing yet.') });
			return;
		}

		const list = root.createDiv({ cls: 'ghs-activity' });
		for (const entry of activity) {
			const row = list.createDiv({ cls: `ghs-entry ghs-entry-${entry.kind}` });
			row.createSpan({ cls: 'ghs-entry-icon', text: ACTIVITY_ICON[entry.kind] });
			row.createSpan({ cls: 'ghs-entry-text', text: entry.text });
			this.timeNodes.push({
				el: row.createSpan({ cls: 'ghs-entry-time', text: shortAgo(entry.at) }),
				at: entry.at,
			});
		}
	}

	/**
	 * Repaints only what moves between renders. Called on every tick while a
	 * transfer or a countdown is live, so it must stay cheap and must cope with
	 * being called before the first render has built anything.
	 */
	paintProgress(): void {
		const progress = this.host.getProgress();
		const countdown = this.host.getPushCountdown();

		if (this.donutEl) {
			this.donutEl.toggle(countdown !== null);
			if (countdown) {
				this.donutEl.style.setProperty('--ultisync-donut', String(countdownFraction(countdown)));
				this.donutEl.setAttribute(
					'aria-label',
					t`Pushing in ${Math.ceil(countdown.remaining / 1000)}s`,
				);
			}
		}

		if (!this.progressEl || !this.progressFillEl || !this.progressTextEl) return;

		this.progressEl.toggle(progress !== null);
		this.progressTextEl.toggle(progress !== null);
		if (!progress) return;

		const percent = progressPercent(progress);
		this.progressFillEl.style.width = `${percent}%`;
		this.progressTextEl.setText(
			t`${t(PHASE_VERB[progress.phase])} ${progress.done} of ${progress.total} file(s) — ${percent}%`,
		);
	}

	private fact(parent: HTMLElement, label: string, value: string): void {
		const row = parent.createDiv({ cls: 'ghs-fact' });
		row.createSpan({ cls: 'ghs-fact-label', text: label });
		row.createSpan({ cls: 'ghs-fact-value', text: value });
	}

	private timeFact(parent: HTMLElement, label: string, iso: string | null): void {
		const row = parent.createDiv({ cls: 'ghs-fact' });
		row.createSpan({ cls: 'ghs-fact-label', text: label });

		const parsed = iso ? Date.parse(iso) : Number.NaN;
		const at = Number.isNaN(parsed) ? null : parsed;

		this.timeNodes.push({
			el: row.createSpan({
				cls: 'ghs-fact-value',
				text: at === null ? t('never') : shortAgo(at),
			}),
			at,
		});
	}
}
