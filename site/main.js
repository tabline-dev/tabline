const header = document.querySelector('.site-header');
const menuButton = document.querySelector('.menu-button');
const nav = document.getElementById('site-nav');

function markScrolled() {
  header.classList.toggle('scrolled', window.scrollY > 8);
}

markScrolled();
window.addEventListener('scroll', markScrolled, { passive: true });

function setMenuOpen(open) {
  nav.classList.toggle('open', open);
  menuButton.setAttribute('aria-expanded', String(open));
}

menuButton.addEventListener('click', () => {
  setMenuOpen(menuButton.getAttribute('aria-expanded') !== 'true');
});

nav.addEventListener('click', (event) => {
  if (event.target instanceof HTMLAnchorElement) setMenuOpen(false);
});

for (const command of document.querySelectorAll('.command')) {
  const button = command.querySelector('.copy');
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(command.dataset.command);
      button.textContent = 'Copied';
      button.classList.add('copied');
    } catch {
      button.textContent = 'Select';
    }
    setTimeout(() => {
      button.textContent = 'Copy';
      button.classList.remove('copied');
    }, 1800);
  });
}

function showSignupReply(form, text, failed) {
  const reply = form.querySelector('.signup-reply');
  reply.setAttribute('role', failed ? 'alert' : 'status');
  reply.classList.toggle('is-error', failed);
  reply.textContent = text;
}

async function joinWaitlist(form) {
  const fields = new FormData(form);
  const response = await fetch(form.action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: fields.get('email'),
      plan: fields.get('plan'),
      source: fields.get('source'),
    }),
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.error ?? 'Could not sign you up. Try again later.');
  return answer.email;
}

for (const form of document.querySelectorAll('.signup')) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const email = await joinWaitlist(form);
      form.querySelector('input[type="email"]').value = '';
      showSignupReply(form, `You're on the list as ${email}.`, false);
    } catch (error) {
      const message =
        error instanceof TypeError ? 'Could not reach the server. Try again later.' : error.message;
      showSignupReply(form, message, true);
    } finally {
      button.disabled = false;
    }
  });
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function setClipTime(clip, time) {
  for (const element of clip.querySelectorAll('[data-at]')) {
    element.classList.toggle('is-on', time >= Number(element.dataset.at));
  }
  for (const element of clip.querySelectorAll('[data-on]')) {
    element.classList.toggle('is-on', time >= Number(element.dataset.on));
    if (element.dataset.live !== undefined) {
      element.classList.toggle('is-live', time >= Number(element.dataset.live));
    }
  }
  for (const element of clip.querySelectorAll('[data-type]')) {
    const from = Number(element.dataset.from);
    const to = Number(element.dataset.to);
    const text = element.dataset.type;
    const shown =
      time < from || time >= Number(element.dataset.until)
        ? 0
        : Math.min(1, (time - from) / (to - from));
    element.textContent = text.slice(0, Math.round(shown * text.length));
    element.parentElement.classList.toggle('is-typing', shown > 0);
  }
  const steps = [...clip.querySelectorAll('.clip-steps li')];
  const ending = clip.querySelector('video').duration || Number.POSITIVE_INFINITY;
  steps.forEach((step, index) => {
    const from = Number(step.dataset.from);
    const next = index + 1 < steps.length ? Number(steps[index + 1].dataset.from) : ending;
    const active = Number.isFinite(time) && time >= from && time < next;
    step.classList.toggle('is-active', active);
    step.classList.toggle('is-past', Number.isFinite(time) && time >= next);
    step.style.setProperty(
      '--progress',
      active ? String(Math.min(1, (time - from) / (next - from))) : time >= next ? '1' : '0',
    );
  });
}

function loadVideo(video) {
  if (video.dataset.loaded === 'true') return;
  for (const source of video.querySelectorAll('source')) source.src = source.dataset.src;
  video.dataset.loaded = 'true';
  video.load();
}

function followClip(clip) {
  const video = clip.querySelector('video');
  const playButton = clip.querySelector('.clip-play');
  let frame = 0;
  const tick = () => {
    setClipTime(clip, video.currentTime);
    frame = video.paused ? 0 : requestAnimationFrame(tick);
  };
  const load = () => loadVideo(video);
  const play = () => {
    load();
    video.play().catch(() => {
      playButton.hidden = false;
    });
  };
  video.addEventListener('play', () => {
    playButton.hidden = true;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(tick);
  });
  video.addEventListener('pause', () => {
    if (reducedMotion.matches) playButton.hidden = false;
  });
  playButton.addEventListener('click', play);
  for (const button of clip.querySelectorAll('[data-seek]')) {
    button.addEventListener('click', () => {
      load();
      video.currentTime = Number(button.dataset.seek);
      setClipTime(clip, video.currentTime);
      play();
    });
  }
  setClipTime(clip, Number.POSITIVE_INFINITY);
  if (reducedMotion.matches) {
    video.removeAttribute('autoplay');
    video.loop = false;
    playButton.hidden = false;
    video.addEventListener('ended', () => setClipTime(clip, Number.POSITIVE_INFINITY));
    return;
  }
  const watcher = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) play();
      else if (!video.paused) video.pause();
    },
    { rootMargin: '200px 0px', threshold: 0.25 },
  );
  watcher.observe(video);
}

for (const clip of document.querySelectorAll('[data-clip]')) followClip(clip);

for (const details of document.querySelectorAll('[data-details]')) {
  if (reducedMotion.matches) continue;
  const watcher = new IntersectionObserver(
    ([entry]) => {
      details.classList.toggle('is-on', entry.isIntersecting);
    },
    { threshold: 0.3 },
  );
  watcher.observe(details);
}
