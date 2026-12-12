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

for (const form of document.querySelectorAll('.signup')) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    form.querySelector('.signup-reply').textContent =
      'Sign-up is not open yet. Watch the GitHub repository for news.';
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

const clamp = (value) => Math.min(1, Math.max(0, value));

function followTabs(section) {
  if (reducedMotion.matches) return;
  const track = section.querySelector('.tabs-track');
  const sticky = section.querySelector('.tabs-sticky');
  const states = [...section.querySelectorAll('.tabs-states li')];
  const board = section.querySelector('.tabs-board');
  const [chaosVideo, boardVideo] = section.querySelectorAll('.tabs-state video');
  const playButton = section.querySelector('.clip-play');
  const switchFrom = 0.5;
  const switchTo = 0.62;
  let near = false;
  let boardShown = false;
  let frame = 0;

  section.classList.add('is-scroll');

  const geometry = () => {
    const stickyTop = parseFloat(getComputedStyle(sticky).top) || 0;
    const room = Math.max(1, track.offsetHeight - sticky.offsetHeight);
    const trackTop = track.getBoundingClientRect().top;
    return { stickyTop, room, trackTop };
  };

  const keepPlaying = (video, visible) => {
    if (near && visible) {
      if (video.paused) {
        video.play().catch(() => {
          playButton.hidden = false;
        });
      }
    } else if (!video.paused) {
      video.pause();
    }
  };

  const update = () => {
    frame = 0;
    const { stickyTop, room, trackTop } = geometry();
    const progress = clamp((stickyTop - trackTop) / room);
    const linear = clamp((progress - switchFrom) / (switchTo - switchFrom));
    const mix = linear * linear * (3 - 2 * linear);
    const onBoard = mix >= 0.5;
    section.style.setProperty('--mix', mix.toFixed(3));
    board.classList.toggle('is-hidden', mix === 0);
    states.forEach((state, index) => {
      const active = (index === 1) === onBoard;
      state.classList.toggle('is-active', active);
      state.querySelector('button').setAttribute('aria-pressed', String(active));
    });
    states[0].style.setProperty('--progress', clamp(progress / switchFrom).toFixed(3));
    states[1].style.setProperty(
      '--progress',
      clamp((progress - switchTo) / (1 - switchTo)).toFixed(3),
    );
    if (mix > 0 && !boardShown) boardVideo.currentTime = 0;
    boardShown = mix > 0;
    keepPlaying(chaosVideo, mix < 1);
    keepPlaying(boardVideo, mix > 0);
  };

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);

  for (const button of section.querySelectorAll('[data-progress]')) {
    button.addEventListener('click', () => {
      const { stickyTop, room, trackTop } = geometry();
      const target = window.scrollY + trackTop - stickyTop + Number(button.dataset.progress) * room;
      window.scrollTo({ top: Math.round(target) });
    });
  }

  playButton.addEventListener('click', () => {
    playButton.hidden = true;
    update();
  });

  const watcher = new IntersectionObserver(
    ([entry]) => {
      near = entry.isIntersecting;
      if (near) {
        loadVideo(chaosVideo);
        loadVideo(boardVideo);
      }
      schedule();
    },
    { rootMargin: '200px 0px' },
  );
  watcher.observe(track);
  update();
}

for (const section of document.querySelectorAll('[data-tabs]')) followTabs(section);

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
