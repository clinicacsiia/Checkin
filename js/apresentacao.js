// Apresentação do Checkin CSI: só navegação entre slides. Sem rede, sem dado de paciente.
(function () {
  'use strict';
  var VERSAO = '20261204a';
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
  var pos = document.getElementById('apPos');
  var prog = document.getElementById('apProg');
  var atual = -1;

  function ir(n, foco) {
    n = Math.max(0, Math.min(slides.length - 1, n));
    if (n === atual) return;
    slides.forEach(function (s, i) {
      s.classList.toggle('ativo', i === n);
      s.classList.toggle('passou', i < n);
      s.setAttribute('aria-hidden', i === n ? 'false' : 'true');
    });
    atual = n;
    pos.textContent = (n + 1) + ' / ' + slides.length;
    prog.style.width = ((n + 1) / slides.length * 100) + '%';
    document.getElementById('apAnt').disabled = n === 0;
    document.getElementById('apProx').disabled = n === slides.length - 1;
    if (history.replaceState) history.replaceState(null, '', '#' + (n + 1));
    if (foco) { var t = slides[n].querySelector('h1,h2'); if (t) t.focus({ preventScroll: true }); }
  }

  document.getElementById('apAnt').addEventListener('click', function () { ir(atual - 1, true); });
  document.getElementById('apProx').addEventListener('click', function () { ir(atual + 1, true); });
  document.getElementById('apTela').addEventListener('click', function () {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
  });
  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'A')) { e.preventDefault(); ir(atual + 1, true); }
    else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); ir(atual - 1, true); }
    else if (k === 'Home') { ir(0, true); }
    else if (k === 'End') { ir(slides.length - 1, true); }
  });
  var x0 = null;
  document.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (x0 === null) return;
    var dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 60) ir(atual + (dx < 0 ? 1 : -1), true);
  }, { passive: true });

  var inicio = parseInt((location.hash || '').slice(1), 10);
  ir(isNaN(inicio) ? 0 : inicio - 1, false);
})();
