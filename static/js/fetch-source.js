/* Shared source selector and manual match import for the dashboard and history. */
(function () {
  'use strict';

  var toggle = document.getElementById('source-toggle');
  var label = document.getElementById('fetch-source-label');
  var status = document.getElementById('fetch-status');
  var fetchBtn = document.getElementById('fetch-now');
  if (!toggle || !label || !status || !fetchBtn) return;

  var buttons = Array.from(toggle.querySelectorAll('.source-btn'));
  var unavailable = buttons.map(function (button) { return button.disabled; });
  var busy = false;
  var messageKey = 'dota-fetch-result';

  function setBusy(value) {
    busy = value;
    fetchBtn.disabled = value;
    buttons.forEach(function (button, index) { button.disabled = value || unavailable[index]; });
  }

  function showStatus(message, isError) {
    status.textContent = message;
    status.className = isError ? 'fs-sm badge-bad' : 'muted fs-sm';
  }

  function setActive(source) {
    buttons.forEach(function (button) { button.classList.toggle('active', button.dataset.source === source); });
    label.textContent = source === 'stratz' ? 'Stratz' : 'OpenDota';
  }

  async function post(url, body) {
    var response = await fetch(url, {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: body
    });
    var data = await response.json();
    if (!response.ok || data.status !== 'success') throw new Error(data.message || 'Не удалось выполнить запрос');
    return data;
  }

  try {
    var previousMessage = sessionStorage.getItem(messageKey);
    if (previousMessage) {
      sessionStorage.removeItem(messageKey);
      showStatus(previousMessage, false);
    }
  } catch (_) { /* Storage can be disabled; the import still works. */ }

  buttons.forEach(function (button) {
    button.addEventListener('click', async function () {
      if (busy || button.disabled) return;
      setBusy(true);
      showStatus('Смена источника…', false);
      try {
        var data = await post('/api/fetch-source', 'source=' + encodeURIComponent(button.dataset.source));
        setActive(data.source);
        showStatus('Источник изменён', false);
      } catch (error) {
        showStatus(error.message || 'Ошибка при смене источника', true);
      } finally {
        setBusy(false);
      }
    });
  });

  fetchBtn.addEventListener('click', async function () {
    if (busy) return;
    var active = toggle.querySelector('.source-btn.active');
    var source = active ? active.dataset.source : 'opendota';
    setBusy(true);
    showStatus('Загрузка матчей…', false);
    try {
      var data = await post('/api/fetch', 'source=' + encodeURIComponent(source) + '&max=50');
      var message = data.message || 'Загрузка завершена';
      try { sessionStorage.setItem(messageKey, message); } catch (_) { /* Optional. */ }
      showStatus(message + ' Обновляем страницу…', false);
      // Reload preserves filters, pagination and the current URL. The server marks
      // these pages no-store so history and statistics come from the new data.
      window.location.reload();
    } catch (error) {
      showStatus(error.message || 'Ошибка при загрузке матчей', true);
      setBusy(false);
    }
  });
})();
