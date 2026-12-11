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
