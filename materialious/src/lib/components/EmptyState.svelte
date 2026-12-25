<script lang="ts">
	let { icon, title, description }: { icon: string; title: string; description: string } = $props();
</script>

<div class="empty-state">
	<i class="extra" aria-hidden="true">{icon}</i>
	<h6>{title}</h6>
	<p>{description}</p>
</div>

<style>
	.empty-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		padding: 3rem 1rem;
		text-align: center;
	}

	.empty-state i {
		margin-bottom: 0.5rem;
		color: var(--primary);
	}

	.empty-state h6,
	.empty-state p {
		margin: 0;
	}

	.empty-state p {
		max-width: 20rem;
		color: var(--on-surface-variant);
	}
</style>
