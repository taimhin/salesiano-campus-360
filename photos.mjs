const { photos } = await fetch('./campus.json', {cache:'no-cache'}).then(r=>r.json());
const grid = document.querySelector('.photo-grid');
for (const photo of photos) {
  const card = document.createElement('figure');
  card.className = 'photo-card';
  card.innerHTML = '<button class="photo-open" type="button"><img loading="lazy"><span class="photo-zoom-hint" aria-hidden="true">放大檢視 ↗</span></button><figcaption></figcaption>';
  const img = card.querySelector('img');
  img.src = photo.url;
  img.alt = photo.description || photo.name;
  card.querySelector('button').ariaLabel = '放大瀏覽：' + photo.name;
  card.querySelector('figcaption').textContent = [photo.name, photo.description].filter(Boolean).join(' · ');
  grid.append(card);
}
if (!photos.length) grid.textContent = '暫時未有相片。';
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

