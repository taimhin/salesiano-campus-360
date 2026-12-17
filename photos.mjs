const dialog = document.getElementById('photo-viewer');
const entries = [...document.querySelectorAll('.photo-card')].map(card => ({
  button: card.querySelector('.photo-open'),
  image: card.querySelector('.photo-open img'),
  title: card.querySelector('figcaption').textContent.trim()
}));
const image = document.getElementById('viewer-image');
const title = document.getElementById('viewer-title');
const count = document.getElementById('photo-count');
let current = 0;

function showPhoto(index) {
  current = (index + entries.length) % entries.length;
  const photo = entries[current];
  image.src = photo.image.src;
  image.alt = photo.image.alt;
  title.textContent = photo.title;
  count.textContent = `${String(current + 1).padStart(2, '0')} / ${String(entries.length).padStart(2, '0')}`;
}

entries.forEach((photo, index) => {
  photo.button.addEventListener('click', () => {
    showPhoto(index);
    dialog.showModal();
  });
});

document.getElementById('photo-close').addEventListener('click', () => dialog.close());
document.getElementById('photo-previous').addEventListener('click', () => showPhoto(current - 1));
document.getElementById('photo-next').addEventListener('click', () => showPhoto(current + 1));

dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close();
});

dialog.addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    showPhoto(current - 1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    showPhoto(current + 1);
  }
});
