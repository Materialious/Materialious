<script lang="ts">
	import Popup from '#lib/components/popup/Popup.svelte';
	import PopupItem from '#lib/components/popup/PopupItem.svelte';
	import { addToast } from '#lib/components/Toast.svelte';
	import { _ } from '#lib/i18n/index';
	import {
		sponsorBlockCategories,
		submitSponsorBlockSegments,
		verifySponsorBlockSubmission,
		type DraftSegment,
		type SponsorBlockSubmissionReceipt
	} from '#lib/sponsorblock';
	import { type Category } from 'sponsorblock-api';

	let menuState: 'root' | 'submission' | 'segment' | 'category' | 'confirm' = $state('root');

	let {
		playerElement,
		videoID,
		segments = $bindable(),
		segmentStart = $bindable(),
		selectedSegmentIndex = $bindable(),
		isSubmitting = $bindable(),
		pendingSubmission = $bindable(),
		onSubmitted
	}: {
		playerElement: HTMLMediaElement;
		videoID: string;
		segments: DraftSegment[];
		segmentStart: number | undefined;
		selectedSegmentIndex: number | undefined;
		isSubmitting: boolean;
		pendingSubmission: SponsorBlockSubmissionReceipt | undefined;
		onSubmitted: (videoID: string) => void;
	} = $props();

	let popup: Popup | undefined = $state();
	let openButton: HTMLButtonElement | undefined = $state();

	let submitError: string | undefined = $state(undefined);
	const hasPendingSubmission = $derived(pendingSubmission?.videoID === videoID);
	const isCreatingSegment = $derived(segmentStart !== undefined);
	const allSegmentsDefined = $derived(
		segments.length > 0 && segments.every((segment) => segment.category !== undefined)
	);

	const title = $derived.by(() => {
		if (hasPendingSubmission || selectedSegmentIndex === undefined) return 'SponsorBlock';
		if (menuState === 'category') return $_('layout.sponsors.chooseCategory');
		if (menuState === 'segment') {
			return $_('layout.sponsors.segmentLabel', { index: selectedSegmentIndex + 1 });
		}
		return 'SponsorBlock';
	});

	function goBack() {
		if (menuState === 'category') {
			menuState = 'segment';
		} else if (menuState === 'submission') {
			menuState = 'root';
		} else {
			selectedSegmentIndex = undefined;
			menuState = 'submission';
		}
	}

	function categoryName(category: Category | undefined) {
		const match = sponsorBlockCategories.find((entry) => entry.category === category);
		return match && $_(match.labelKey);
	}

	function formatTime(seconds: number) {
		const totalMilliseconds = Math.round(seconds * 1000);
		const hours = Math.floor(totalMilliseconds / 3600000);
		const minutes = Math.floor((totalMilliseconds % 3600000) / 60000);
		const remainingMilliseconds = totalMilliseconds % 60000;
		const remainingSeconds = Math.floor(remainingMilliseconds / 1000);
		const milliseconds = remainingMilliseconds % 1000;
		const formattedMinutes = hours > 0 ? minutes.toString().padStart(2, '0') : minutes;
		const formattedTime = `${formattedMinutes}:${remainingSeconds
			.toString()
			.padStart(2, '0')}.${milliseconds.toString().padStart(3, '0')}`;

		return hours > 0 ? `${hours}:${formattedTime}` : formattedTime;
	}

	function updateSelectedSegment(updater: (segment: DraftSegment) => DraftSegment) {
		if (selectedSegmentIndex === undefined) return;

		const updatedSegment = updater(segments[selectedSegmentIndex]);

		segments = segments.map((segment, index) =>
			index === selectedSegmentIndex ? updatedSegment : segment
		);
	}

	function updateSelectedSegmentStart() {
		updateSelectedSegment((segment) => ({
			...segment,
			startTime: playerElement.currentTime
		}));
	}

	function updateSelectedSegmentEnd() {
		updateSelectedSegment((segment) => ({
			...segment,
			endTime: playerElement.currentTime
		}));
	}

	function openSubmissionMenu() {
		if (segments.length === 0) return;

		menuState = 'submission';
	}

	function openSegmentMenu(index: number) {
		selectedSegmentIndex = index;
		menuState = 'segment';
	}

	function deleteSelectedSegment() {
		if (selectedSegmentIndex === undefined) return;

		segments = segments.filter((_, index) => index !== selectedSegmentIndex);

		selectedSegmentIndex = undefined;
		menuState = 'submission';
	}

	function updateSelectedSegmentCategory(category: Category) {
		updateSelectedSegment((segment) => ({
			...segment,
			category
		}));
	}

	async function checkSubmission(receipt: SponsorBlockSubmissionReceipt) {
		const verification = await verifySponsorBlockSubmission(receipt);
		console.debug('SponsorBlock submission verification:', verification);

		if (videoID !== receipt.videoID || pendingSubmission !== receipt) return;

		if (verification.confirmed.length !== receipt.segments.length) {
			submitError = $_('layout.sponsors.submissionUnconfirmed');
			addToast({ data: { text: submitError } });
			return;
		}

		pendingSubmission = undefined;
		submitError = undefined;
		clearSegments();
		menuState = 'root';
		addToast({ data: { text: $_('layout.sponsors.segmentsSubmitted') } });
		onSubmitted(receipt.videoID);
	}

	async function submitSegments() {
		if (isSubmitting || (!hasPendingSubmission && !allSegmentsDefined)) return;

		submitError = undefined;
		isSubmitting = true;
		const submittedVideoID = videoID;

		try {
			if (!hasPendingSubmission) {
				const receipt = await submitSponsorBlockSegments(
					submittedVideoID,
					segments,
					playerElement.duration
				);
				console.debug('SponsorBlock submission receipt:', {
					videoID: receipt.videoID,
					segments: receipt.segments
				});
				if (videoID !== submittedVideoID) return;
				pendingSubmission = receipt;
			}

			// A subsequent click only checks the receipt.
			if (pendingSubmission) await checkSubmission(pendingSubmission);
		} catch (error) {
			if (videoID !== submittedVideoID) return;
			submitError =
				error instanceof Error ? error.message : $_('layout.sponsors.failedToSubmitSegments');
			addToast({ data: { text: submitError } });
		} finally {
			if (videoID === submittedVideoID) isSubmitting = false;
		}
	}

	function startSegment() {
		segmentStart = playerElement.currentTime;
	}

	function cancelSegmentCreation() {
		const start = segmentStart;

		segmentStart = undefined;

		if (start !== undefined) {
			addToast({
				data: {
					text: $_('layout.sponsors.cancelledSegment', {
						time: formatTime(start)
					})
				}
			});
		}
	}

	function stopSegment() {
		if (segmentStart === undefined) return;

		const segment: DraftSegment = {
			startTime: segmentStart,
			endTime: playerElement.currentTime
		};

		segments = [...segments, segment];

		segmentStart = undefined;
	}

	function clearSegments() {
		segments = [];
		segmentStart = undefined;
		selectedSegmentIndex = undefined;
	}

	function previewSegment(index: number) {
		const segment = segments[index];

		if (!segment) return;

		selectedSegmentIndex = index;
		playerElement.currentTime = segment.startTime;
	}
</script>

<button
	bind:this={openButton}
	class="surface-container-highest"
	aria-label="SponsorBlock"
	aria-haspopup="dialog"
	onclick={() => popup?.show(openButton)}
>
	<i>block</i>
</button>

<Popup
	bind:this={popup}
	{title}
	width="26rem"
	onBack={hasPendingSubmission || menuState === 'root' ? undefined : goBack}
>
	<div inert={isSubmitting}>
		{#if hasPendingSubmission}
			<p>{submitError ?? $_('layout.sponsors.submissionUnconfirmed')}</p>
			<PopupItem icon="refresh" loading={isSubmitting} onclick={submitSegments}>
				{isSubmitting
					? $_('layout.sponsors.checkingSubmission')
					: $_('layout.sponsors.checkSubmission')}
			</PopupItem>
			<PopupItem
				icon="delete"
				onclick={() => {
					pendingSubmission = undefined;
					submitError = undefined;
					clearSegments();
					menuState = 'root';
				}}
			>
				{$_('layout.sponsors.discardDrafts')}
			</PopupItem>
		{:else if menuState === 'submission'}
			<PopupItem
				icon="send"
				loading={isSubmitting}
				disabled={!allSegmentsDefined || isSubmitting}
				onclick={() => (menuState = 'confirm')}
			>
				{isSubmitting ? $_('layout.sponsors.submitting') : $_('layout.sponsors.submit')}
			</PopupItem>
			{#each segments as segment, index (segment)}
				<PopupItem
					icon={segment.category ? 'label' : 'error'}
					value={segment.category
						? categoryName(segment.category)
						: $_('layout.sponsors.noCategorySelected')}
					opensView
					onclick={() => openSegmentMenu(index)}
				>
					{$_('layout.sponsors.segmentLabel', { index: index + 1 })}
				</PopupItem>
			{/each}
		{:else if menuState === 'confirm'}
			{#each segments as segment, index (segment)}
				<PopupItem
					icon="play_arrow"
					value={categoryName(segment.category)}
					onclick={() => previewSegment(index)}
				>
					{$_('layout.sponsors.segmentTimeRange', {
						start: formatTime(segment.startTime),
						end: formatTime(segment.endTime)
					})}
				</PopupItem>
			{/each}
			<PopupItem
				icon="check"
				loading={isSubmitting}
				disabled={isSubmitting}
				onclick={submitSegments}
			>
				{isSubmitting ? $_('layout.sponsors.submitting') : $_('layout.sponsors.confirmSubmit')}
			</PopupItem>
		{:else if menuState === 'segment' && selectedSegmentIndex !== undefined}
			<PopupItem
				icon="category"
				value={categoryName(segments[selectedSegmentIndex].category)}
				opensView
				onclick={() => (menuState = 'category')}
			>
				{$_('layout.sponsors.chooseCategory')}
			</PopupItem>
			<PopupItem
				icon="play_arrow"
				value={formatTime(segments[selectedSegmentIndex].startTime)}
				onclick={updateSelectedSegmentStart}
			>
				{$_('layout.sponsors.setSegmentStart')}
			</PopupItem>
			<PopupItem
				icon="stop"
				value={formatTime(segments[selectedSegmentIndex].endTime)}
				onclick={updateSelectedSegmentEnd}
			>
				{$_('layout.sponsors.setSegmentEnd')}
			</PopupItem>
			<PopupItem icon="delete" onclick={deleteSelectedSegment}>{$_('delete')}</PopupItem>
		{:else if menuState === 'category' && selectedSegmentIndex !== undefined}
			{#each sponsorBlockCategories as sponsorCategory (sponsorCategory.category)}
				<PopupItem
					selected={segments[selectedSegmentIndex].category === sponsorCategory.category}
					onclick={() => {
						updateSelectedSegmentCategory(sponsorCategory.category);
						menuState = 'segment';
					}}
				>
					{$_(sponsorCategory.labelKey)}
				</PopupItem>
			{/each}
		{:else}
			<PopupItem
				icon="send"
				value={segments.length.toString()}
				disabled={segments.length === 0}
				opensView
				onclick={openSubmissionMenu}
			>
				{$_('layout.sponsors.openSubmissionMenu')}
			</PopupItem>
			<PopupItem icon="delete" disabled={segments.length === 0} onclick={clearSegments}>
				{$_('layout.sponsors.clearSegments')}
			</PopupItem>
			<PopupItem icon="cancel" disabled={!isCreatingSegment} onclick={cancelSegmentCreation}>
				{$_('layout.sponsors.cancelSegmentCreation')}
			</PopupItem>
			{#if isCreatingSegment}
				<PopupItem icon="stop" value={formatTime(segmentStart ?? 0)} onclick={stopSegment}>
					{$_('layout.sponsors.stopSegmentNow')}
				</PopupItem>
			{:else}
				<PopupItem icon="play_arrow" onclick={startSegment}>
					{$_('layout.sponsors.startSegmentNow')}
				</PopupItem>
			{/if}
		{/if}
	</div>
</Popup>
