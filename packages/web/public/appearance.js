try {
  const root = document.documentElement;
  const theme = localStorage.getItem('tracker.theme');
  const textSize = localStorage.getItem('tracker.textSize');
  if (theme !== null) root.dataset.theme = theme;
  if (textSize !== null) root.dataset.textSize = textSize;
} catch {}
