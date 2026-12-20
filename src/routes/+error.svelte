<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
</script>

<svelte:head><title>{m.error_not_found()} · {m.app_name()}</title></svelte:head>

<div class="page">
	<h1>{m.error_not_found()}</h1>
	<p><a class="btn btn-primary" href={resolve('/')}>{m.error_go_plan()}</a></p>
</div>
