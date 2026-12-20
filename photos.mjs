import { watchCampus } from './campus-data.mjs?v=1';
const grid = document.querySelector('.photo-grid');
const dialog = document.getElementById('photo-viewer');
const image = document.getElementById('viewer-image');
const title = document.getElementById('viewer-title');
const count = document.getElementById('photo-count');
let photos = [], current = 0, lastGallery;
const caption = photo => [photo.name, photo.description].filter(Boolean).join(' · ');

function showPhoto(index) {
  if (!photos.length) return;
  current = (index + photos.length) % photos.length;
  const photo = photos[current];
  image.alt = photo.description || photo.name;
  image.src = photo.url;
  title.textContent = caption(photo);
  count.textContent = String(current + 1).padStart(2,'0') + ' / ' + String(photos.length).padStart(2,'0');
}

function renderGallery(data) {
  const serialized = JSON.stringify(data.photos);
  if (serialized === lastGallery) return;
  lastGallery = serialized;
  const selected = photos[current]?.url;
  photos = data.photos;
  const cards = photos.map((photo,index)=>{
    const card = document.createElement('figure');
    card.className = 'photo-card';
    card.innerHTML = '<button class="photo-open" type="button"><img><span class="photo-zoom-hint" aria-hidden="true">放大檢視 ↗</span></button><figcaption></figcaption>';
    const img = card.querySelector('img');
    img.decoding = 'async';
    img.loading = index < 2 ? 'eager' : 'lazy';
    img.fetchPriority = index < 2 ? 'high' : 'auto';
    img.alt = photo.description || photo.name;
    img.onerror = ()=>{img.onerror = null; img.src = photo.url;};
    img.src = photo.thumb || (photo.url === 'assets/campus-court.jpg' ? 'assets/tour-cover.webp' : photo.url);
    const button = card.querySelector('button');
    button.setAttribute('aria-label','放大瀏覽：' + photo.name);
    button.onclick = ()=>{ showPhoto(index); dialog.showModal(); };
    card.querySelector('figcaption').textContent = caption(photo);
    return card;
  });
  grid.replaceChildren(...cards);
  if (!photos.length) grid.textContent = '暫時未有相片。';
  if (dialog.open) {
    const index = photos.findIndex(p=>p.url === selected);
    if (index < 0) dialog.close();
    else showPhoto(index);
  }
}

document.getElementById('photo-close').onclick = ()=>dialog.close();
document.getElementById('photo-previous').onclick = ()=>showPhoto(current - 1);
document.getElementById('photo-next').onclick = ()=>showPhoto(current + 1);
dialog.onclick = event=>{ if (event.target === dialog) dialog.close(); };
dialog.onkeydown = event=>{
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    showPhoto(current + (event.key === 'ArrowRight' ? 1 : -1));
  }
};
watchCampus(renderGallery, ()=>{grid.textContent = '相簿暫時未能載入，稍後會自動重試。';});
