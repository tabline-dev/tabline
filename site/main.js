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

function followClip(clip) {
  const video = clip.querySelector('video');
  const playButton = clip.querySelector('.clip-play');
  let frame = 0;
  const tick = () => {
    setClipTime(clip, video.currentTime);
    frame = video.paused ? 0 : requestAnimationFrame(tick);
  };
  const load = () => {
    if (video.dataset.loaded === 'true') return;
    for (const source of video.querySelectorAll('source')) source.src = source.dataset.src;
    video.dataset.loaded = 'true';
    video.load();
  };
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

function followCompare(compare) {
  const [before, after] = compare.querySelectorAll('video');
  const videos = [before, after];
  const playButton = compare.querySelector('.clip-play');
  let frame = 0;
  const load = () => {
    for (const video of videos) {
      if (video.dataset.loaded === 'true') continue;
      for (const source of video.querySelectorAll('source')) source.src = source.dataset.src;
      video.dataset.loaded = 'true';
      video.load();
    }
  };
  const keepInStep = () => {
    if (Math.abs(before.currentTime - after.currentTime) > 0.08)
      before.currentTime = after.currentTime;
    frame = after.paused ? 0 : requestAnimationFrame(keepInStep);
  };
  const play = () => {
    load();
    before.currentTime = after.currentTime;
    Promise.all(videos.map((video) => video.play())).catch(() => {
      playButton.hidden = false;
    });
  };
  const pause = () => {
    for (const video of videos) video.pause();
  };
  after.addEventListener('play', () => {
    playButton.hidden = true;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(keepInStep);
  });
  after.addEventListener('pause', () => {
    before.pause();
    if (reducedMotion.matches) playButton.hidden = false;
  });
  playButton.addEventListener('click', play);
  if (reducedMotion.matches) {
    for (const video of videos) video.loop = false;
    playButton.hidden = false;
    return;
  }
  const watcher = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) play();
      else if (!after.paused) pause();
    },
    { rootMargin: '200px 0px', threshold: 0.15 },
  );
  watcher.observe(compare);
}

for (const compare of document.querySelectorAll('[data-compare]')) followCompare(compare);
