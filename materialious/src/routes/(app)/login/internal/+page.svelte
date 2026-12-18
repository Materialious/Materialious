<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { createUserBackend, loginUserBackend, type DerivePassword } from '#lib/api/backend/index';
	import { backendFetch } from '#lib/api/backend/request';
	import { syncAuthTokenFromCloud } from '#lib/auth';
	import { materialiousBackendStore } from '#lib/store';
	import { _ } from '#lib/i18n/index';
	import { isOwnBackend } from '#lib/shared/index';
	import * as comlink from 'comlink';
	import { onMount, onDestroy, tick } from 'svelte';
	import PasswordStrength from '#lib/components/PasswordStrength.svelte';
	import QuickConnectReceiver from '#lib/components/QuickConnectReceiver.svelte';
	import { solveChallenge } from 'altcha-lib';
	import type { Solution, Challenge } from 'altcha-lib/types';
	import { deriveKey } from 'altcha-lib/algorithms/web/pbkdf2';
	import { isAndroidTv } from '#lib/utils';
	import { PinInput } from 'melt/builders';
	import { USERNAME_TAKEN } from '#lib/auth/userCreateError';

	const registrationAllowed = $derived(!!isOwnBackend()?.registrationAllowed);
	const captchaDisabled = $derived(!!isOwnBackend()?.captchaDisabled);

	let needToRegister = $state(false);
	let quickConnectMode = $state(isAndroidTv() && !!isOwnBackend()?.quickConnect);

	let username = $state('');
	let rawPassword = $state('');
	let twoFactorRequired = $state(false);
	let twoFactorToken = $state('');
	let twoFactorContainer = $state<HTMLElement>();
	let isLoading = $state(false);
	let failed = $state(false);
	let registrationError = $state<'username_taken' | 'failed'>('failed');

	const twoFactorPin = new PinInput({
		maxLength: 6,
		type: 'numeric',
		placeholder: '',
		disabled: () => isLoading,
		value: () => twoFactorToken,
		onValueChange: (value) => {
			twoFactorToken = value;
			if (value) failed = false;
		},
		onComplete: (value) => {
			twoFactorToken = value;
			void submit();
		}
	});

	type CaptchaPayload = { solution: Solution; challenge: Challenge };
	let captchaPayload = $state<CaptchaPayload | null>(null);
	let captchaState = $state<'idle' | 'solving' | 'solved' | 'error'>('idle');
	let captchaRequest: Promise<boolean> | null = null;

	let worker: Worker | undefined;
	let derivePassword: DerivePassword;

	onMount(() => {
		worker = new Worker(new URL('../../../../lib/workers/derivePassword.ts', import.meta.url), {
			type: 'module'
		});
		const workerApi = comlink.wrap(worker);

		derivePassword = (workerApi as any).derivePassword as DerivePassword;

		void solveCaptchaChallenge();
		return materialiousBackendStore.subscribe(cancelTwoFactor);
	});

	onDestroy(() => worker?.terminate());

	function cancelTwoFactor() {
		twoFactorRequired = false;
		twoFactorToken = '';
		rawPassword = '';
		failed = false;
	}

	function solveCaptchaChallenge(): Promise<boolean> {
		if (captchaDisabled) {
			return Promise.resolve(true);
		}
		if (captchaRequest) return captchaRequest;

		captchaPayload = null;
		captchaState = 'solving';

		captchaRequest = (async () => {
			try {
				const resp = await backendFetch('/api/captcha');
				const challenge = await resp.json();

				// If the remote backend has captcha disabled, it returns an empty body.
				if (Object.keys(challenge).length === 0) {
					captchaState = 'solved';
					return true;
				}

				const solution = await solveChallenge({ challenge, deriveKey });

				if (!solution) {
					captchaState = 'error';
					return false;
				}

				captchaPayload = {
					solution,
					challenge
				};
				captchaState = 'solved';
				return true;
			} catch {
				captchaState = 'error';
				return false;
			}
		})().finally(() => {
			captchaRequest = null;
		});
		return captchaRequest;
	}

	async function getQuickConnectCaptcha() {
		if (captchaDisabled) return { verified: true, payload: null };
		if (captchaState !== 'solved') await solveCaptchaChallenge();
		return { verified: captchaState === 'solved', payload: captchaPayload };
	}

	function focusTwoFactor() {
		twoFactorContainer?.querySelector('input')?.focus();
	}

	function onLogin(event: Event) {
		event.preventDefault();
		void submit();
	}

	async function submit() {
		if (isLoading || !derivePassword) return;
		if (twoFactorRequired && !/^\d{6}$/.test(twoFactorToken)) return;

		isLoading = true;
		failed = false;
		registrationError = 'failed';
		try {
			// The captcha is single use and re-solved after every attempt, so wait
			// for it rather than dropping a submit (e.g. an auto-submitted code).
			if (!captchaDisabled && captchaState !== 'solved' && !(await solveCaptchaChallenge())) {
				return;
			}
			const result = needToRegister
				? await createUserBackend(username, rawPassword, captchaPayload, derivePassword)
				: await loginUserBackend(
						username,
						rawPassword,
						captchaPayload,
						derivePassword,
						twoFactorRequired ? twoFactorToken : undefined
					);
			if (result === 'success') {
				cancelTwoFactor();
				// The Invidious link lives in the account profile, not in this
				// browser, so a fresh device has to read it back after signing in.
				await syncAuthTokenFromCloud();
				await goto(resolve('/(app)'), { replace: true });
				return;
			}
			if (result === 'two_factor_required') twoFactorRequired = true;
			else {
				failed = true;
				if (needToRegister) registrationError = result;
			}
		} catch {
			failed = true;
			if (needToRegister) registrationError = 'failed';
		} finally {
			isLoading = false;
			twoFactorToken = '';
		}
		void solveCaptchaChallenge();
		if (twoFactorRequired) {
			await tick();
			focusTwoFactor();
		}
	}

	function onQuickConnected() {
		goto(resolve('/(app)'), { replace: true });
	}
</script>

<nav class="center-align">
	<article class="padding left-align login-card">
		{#if isOwnBackend()?.quickConnect}
			<div class="tabs scroll" role="tablist" aria-label={$_('login')}>
				<a
					id="password-login-tab"
					href="#password"
					role="tab"
					aria-controls="password-login"
					aria-selected={!quickConnectMode}
					class:active={!quickConnectMode}
					onclick={(event) => {
						event.preventDefault();
						quickConnectMode = false;
					}}>{$_('loginWithPassword')}</a
				>
				<a
					id="quick-connect-login-tab"
					href="#quick-connect"
					role="tab"
					aria-controls="quick-connect-login"
					aria-selected={quickConnectMode}
					class:active={quickConnectMode}
					onclick={(event) => {
						event.preventDefault();
						cancelTwoFactor();
						quickConnectMode = true;
					}}>{$_('loginWithQuickConnect')}</a
				>
			</div>
			<div class="space"></div>
		{/if}
		{#if !quickConnectMode}
			<div
				id="password-login"
				role={isOwnBackend()?.quickConnect ? 'tabpanel' : undefined}
				aria-labelledby={isOwnBackend()?.quickConnect ? 'password-login-tab' : undefined}
			>
				<h5>
					{$_(twoFactorRequired ? 'twoFactor.title' : needToRegister ? 'createAccount' : 'login')}
				</h5>
				<p class="no-margin" id={twoFactorRequired ? 'two-factor-code-label' : undefined}>
					{$_(
						twoFactorRequired
							? 'twoFactor.enterCode'
							: needToRegister
								? 'materialiousCreate'
								: 'materialiousLogin'
					)}
				</p>

				<form onsubmit={onLogin}>
					{#if twoFactorRequired}
						<div class="two-factor" bind:this={twoFactorContainer}>
							{#if isAndroidTv()}
								<div class="field label prefix surface-container-highest" class:invalid={failed}>
									<i>security</i>
									<input
										id="login-two-factor"
										value={twoFactorToken}
										oninput={(event) => {
											twoFactorToken = event.currentTarget.value;
											failed = false;
											if (/^\d{6}$/.test(twoFactorToken)) void submit();
										}}
										type="text"
										inputmode="numeric"
										autocomplete="one-time-code"
										pattern={'[0-9]{6}'}
										minlength="6"
										maxlength="6"
										placeholder=" "
										disabled={isLoading}
										required
									/>
									<label for="login-two-factor">{$_('twoFactor.code')}</label>
								</div>
							{:else}
								<div
									{...twoFactorPin.root}
									class="two-factor-pin"
									role="group"
									aria-labelledby="two-factor-code-label"
								>
									{#each twoFactorPin.inputs as input, index (index)}
										<div
											class="field border surface-container-highest no-margin two-factor-digit"
											class:invalid={failed}
										>
											<input
												{...input}
												value={twoFactorToken[index] ?? ''}
												aria-label={`${$_('twoFactor.code')} ${index + 1}`}
												autocomplete={index === 0 ? 'one-time-code' : 'off'}
												pattern="[0-9]"
												required
											/>
										</div>
									{/each}
								</div>
							{/if}
							{#if failed}
								<output class="invalid center-align" role="alert"
									>{$_('twoFactor.invalidCode')}</output
								>
							{/if}
						</div>
					{:else}
						<div
							class="field label prefix surface-container-highest"
							class:invalid={failed && needToRegister}
						>
							<i>person</i>
							<input
								bind:value={username}
								id="username"
								name="username"
								type="text"
								autocomplete="username"
								disabled={isLoading}
								required
							/>
							<label for="username">{$_('username')}</label>
							{#if failed && needToRegister}
								<output class="invalid"
									>{$_(
										registrationError === USERNAME_TAKEN ? 'usernameTaken' : 'registrationFailed'
									)}</output
								>
							{/if}
						</div>
						<div
							class="field label prefix surface-container-highest"
							class:invalid={failed && !needToRegister}
						>
							<i>password</i>
							<input
								bind:value={rawPassword}
								id="password"
								name="password"
								type="password"
								autocomplete={needToRegister ? 'new-password' : 'current-password'}
								disabled={isLoading}
								required
							/>
							<label for="password">{$_('password')}</label>
							{#if failed && !needToRegister}
								<output class="invalid">{$_('invalidPassword')}</output>
							{/if}
						</div>
						<PasswordStrength password={rawPassword} show={needToRegister} />
					{/if}

					<nav class="right-align">
						{#if twoFactorRequired}
							<button type="button" class="border" disabled={isLoading} onclick={cancelTwoFactor}>
								<i>arrow_back</i>
								<span>{$_('cancel')}</span>
							</button>
							<div class="max"></div>
						{:else}
							<span class="registration-toggle">
								<button
									type="button"
									class="secondary"
									disabled={!registrationAllowed || isLoading}
									onclick={() => {
										needToRegister = !needToRegister;
										cancelTwoFactor();
									}}
								>
									<span>{$_(!needToRegister ? 'needRegister' : 'needLogin')}</span>
								</button>
								{#if !registrationAllowed}
									<div class="tooltip bottom">{$_('registrationDisabled')}</div>
								{/if}
							</span>
						{/if}
						<button type="submit" disabled={isLoading}>
							{#if isLoading}
								<progress class="circle indeterminate small"></progress>
							{:else}
								<i>done</i>
							{/if}
							<span>{$_(needToRegister ? 'createAccount' : 'login')}</span>
						</button>
					</nav>
				</form>
			</div>
		{:else}
			<div id="quick-connect-login" role="tabpanel" aria-labelledby="quick-connect-login-tab">
				<h5>{$_('quickConnect.title')}</h5>
				<p class="no-margin">{$_('quickConnect.subtitle')}</p>
				<QuickConnectReceiver
					onConnected={onQuickConnected}
					getCaptcha={getQuickConnectCaptcha}
					onCaptchaUsed={() => void solveCaptchaChallenge()}
				/>
			</div>
		{/if}
		{#if !captchaDisabled && captchaState === 'error'}
			<div class="space"></div>
			<div class="surface-container-highest center-align small-padding max">
				<div class="center-align middle-align horizontal">
					<i class="red-text">error</i>
					<span>{$_('captchaFailed')}</span>
					<button
						type="button"
						class="chip circle small red-text"
						onclick={() => void solveCaptchaChallenge()}
					>
						<i>refresh</i>
					</button>
				</div>
			</div>
		{/if}
	</article>
</nav>

<style>
	.login-card {
		width: 100%;
		max-width: 440px;
	}

	.two-factor {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-block: 1.5rem 0.5rem;
	}

	.two-factor-pin {
		display: flex;
		justify-content: center;
		gap: 0.5rem;
	}

	.two-factor-digit {
		flex: 1;
		min-width: 0;
		max-width: 3.5rem;
	}

	.two-factor-digit input {
		padding-inline: 0;
		text-align: center;
		font-size: 1.25rem;
	}

	.registration-toggle {
		position: relative;
		display: inline-flex;
	}
</style>
