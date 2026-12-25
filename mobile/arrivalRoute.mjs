// Routes carry only public navigation data. Codes, identifiers and age must
// stay out of returnPage, persistent storage, deep links and error messages.
export function canAuthenticate(account) {
  return !!account?.configured && !!account.ready && !account.offline &&
    !account.userId && !account.paused && !account.expired;
}

export function registrationAge(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{1,3}$/.test(text)) return null;
  const age = Number(text);
  return age >= 16 && age <= 120 ? age : null;
}

function route(creating, destination) {
  const intent = { page: creating ? 'firstProfile' : 'today', at: Date.now() };
  if (destination?.page === 'live') {
    intent.page = 'live';
    if (/^[A-Z0-9]{6}$/.test(destination.code)) intent.code = destination.code;
    if (['you', 'today', 'journey', 'history', 'psalm', 'listen', 'player', 'check'].includes(destination.from)) intent.from = destination.from;
  } else if (destination?.page === 'host') {
    intent.page = 'host';
    if (['music','mic','encoder'].includes(destination.audio)) intent.audio = destination.audio;
    if (intent.audio === 'music' && /^[a-z0-9-]{1,32}$/.test(destination.piece || '')) intent.piece = destination.piece;
  } else if (['you','journey','plan','listen','today','settings','gate'].includes(destination?.page)) {
    intent.page = destination.page;
  }
  return intent;
}

export async function startEntryAuth(account, mode, returnPage, destination, activate) {
  if (!canAuthenticate(account) || !returnPage || !['signup', 'login'].includes(mode)) {
    return 'unavailable';
  }
  // A live invite or newer action owns its own callback. Never replace it.
  if (returnPage.current) return 'pending';
  const creating = mode === 'signup';
  const intent = route(creating, destination);
  returnPage.current = intent;
  try {
    const completed = activate ? await activate() :
      creating ? await account.signUp() : await account.signIn();
    if (completed === true) return 'activated';
    if (returnPage.current === intent) returnPage.current = null;
    return 'cancelled';
  } catch {
    if (returnPage.current === intent) returnPage.current = null;
    return 'failed';
  }
}

export function authIssue(error) {
  const code = error?.errors?.[0]?.code || error?.code;
  if (code === 'verification_expired' || code === 'verification_too_many_attempts' ||
      code === 'form_code_expired') return 'expired';
  if (code === 'form_code_incorrect' || code === 'verification_failed') return 'incorrect';
  if (code === 'too_many_requests' || error?.status === 429) return 'limited';
  if (code === 'form_password_pwned' || code === 'form_password_not_strong_enough') return 'unsafePassword';
  if (code === 'form_password_length_too_short' || code === 'password_too_short') return 'shortPassword';
  if (code === 'form_password_validation_failed' || code === 'form_password_size_in_bytes_exceeded') return 'password';
  if (code === 'additional_step' || code === 'strategy_for_user_invalid' ||
      code === 'factor_not_found' || code === 'captcha_missing_token' ||
      code === 'form_param_format_invalid' ||
      code === 'captcha_invalid' || code === 'captcha_not_enabled' ||
      code === 'form_param_missing' || code === 'form_param_not_allowed') return 'additional';
  if (['form_identifier_not_allowed_access','form_identifier_not_allowed','email_address_not_allowed','form_identifier_restricted'].includes(code))return 'restrictedAddress';
  if (code === 'form_identifier_exists' || code === 'form_identifier_not_found') return 'address';
  if (['cancelled','SIGN_IN_CANCELLED','ERR_CANCELED'].includes(code)) return 'cancelled';
  return 'failed';
}

const failure = code => Object.assign(new Error('Authentication incomplete.'), {code});
const checked = async request => {
  const {error} = await request;
  if (error) throw error;
};

// The resources are from the active ClerkProvider only. A challenge is owned
// by the mounted screen and cannot be used to sign in after the user leaves.
export function nativeAccess({signIn, signUp, startSSOFlow, resumeSSO, setup, active}) {
  function valid() {
    if (!active()) throw failure('cancelled');
  }

  function completed(resource, creating, finalize) {
    const id = resource?.createdSessionId;
    if (!id || resource.status !== 'complete') throw failure('additional_step');
    return {
      creating,
      email: creating ? resource.emailAddress || '' : '',
      async activate(years) {
        valid();
        if (id !== resource.createdSessionId || resource.status !== 'complete') return false;
        const age = registrationAge(years);
        if (creating && !age) return false;
        const pending = creating ? {sessionId: id, age} : null;
        setup.current = pending;
        try {
          await finalize();
          return true;
        } catch (error) {
          if (setup.current === pending) setup.current = null;
          throw error;
        }
      }
    };
  }

  function googleResult(result,priorSignup) {
      valid();
      if (!result) return;
      if (['cancel','dismiss'].includes(result?.authSessionResult?.type)) throw failure('cancelled');
      const session = result?.createdSessionId;
      if (!session || !result.setActive) throw failure('additional_step');
      // A Google login can transfer into a new sign-up. Ask for age before
      // activating that new session, even when the user started at Sign in.
      const creating = result.signUp?.createdSessionId === session;
      // The stable SSO hook also returns the previous sign-up resource. A
      // different completed sign-in must never activate that older session.
      if (!creating && result.signIn?.firstFactorVerification?.status === 'transferable') {
        throw failure('additional_step');
      }
      if (creating && (session === priorSignup ||
          (result.signIn?.createdSessionId && result.signIn.createdSessionId !== session))) {
        throw failure('cancelled');
      }
      const resource = creating ? result.signUp : result.signIn;
      if (resource?.createdSessionId !== session) throw failure('additional_step');
      return completed(resource, creating, () => result.setActive({session}));
  }
  return {
    resumeGoogle(){
      const restored=resumeSSO?.();
      if(restored)return restored.then(result=>googleResult(result,undefined));
    },
    async google() {
      valid();
      if (!startSSOFlow) throw failure('additional_step');
      const priorSignup = signUp?.createdSessionId;
      const result = await startSSOFlow({
        strategy:'oauth_google', oidcPrompt:'select_account',
        redirectUrl:'ignitepromises://auth-callback'
      });
      if(!result)throw failure('cancelled');
      return googleResult(result,priorSignup);
    },
    async send(mode, emailAddress, years) {
      valid();
      const creating = mode === 'signup';
      if ((creating && !registrationAge(years)) || !['signup','login'].includes(mode)) {
        throw failure('invalid_request');
      }
      const resource = creating ? signUp : signIn;
      if (!resource) throw failure('additional_step');
      // Editing the email starts an entirely new challenge. Only resend()
      // may reuse the previous attempt's identifier.
      if (resource.id && resource.reset) {
        await checked(resource.reset());
        valid();
      }
      if (creating) {
        await checked(signUp.create({emailAddress}));
        valid();
        await checked(signUp.verifications.sendEmailCode());
      } else {
        await checked(signIn.emailCode.sendCode({emailAddress}));
      }
      valid();
      const attempt = resource.id;
      function current() {
        valid();
        if (!attempt || resource.id !== attempt) throw failure('verification_expired');
      }
      current();
      return {
        get expiresAt() {
          const verification = creating ? signUp.verifications.emailAddress : signIn.firstFactorVerification;
          return verification?.expireAt?.getTime() || 0;
        },
        async resend() {
          current();
          await checked(creating ? signUp.verifications.sendEmailCode() : signIn.emailCode.sendCode());
          current();
        },
        async verify(code) {
          current();
          if (!/^\d{6}$/.test(code)) throw failure('form_code_incorrect');
          await checked(creating ? signUp.verifications.verifyEmailCode({code}) :
            signIn.emailCode.verifyCode({code}));
          current();
          // Continue the verified attempt when Clerk requires a password.
          // Never send this field to the profile API or store it in a route.
          if (creating && resource.status === 'missing_requirements' &&
              resource.missingFields?.includes('password') && resource.update) {
            return { setPassword: async password => {
              current();
              if (resource.status !== 'missing_requirements' ||
                  !resource.missingFields?.includes('password')) throw failure('verification_expired');
              if (!password) throw failure('password_too_short');
              await checked(resource.update({password}));
              current();
              return completed(resource,true,()=>checked(resource.finalize()));
            }};
          }
          return completed(resource, creating, () => checked(resource.finalize()));
        },
      };
    },
  };
}
