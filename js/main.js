/* ======= CYNO APP CONTROLLER ======= */
(function () {
  'use strict';

  const els = {
    openBluetoothBtn: document.getElementById('openBluetoothBtn'),
    connectBtnText: document.getElementById('connectBtnText'),
    connectionStatus: document.getElementById('connectionStatus'),
    connectionLabel: document.getElementById('connectionLabel'),

    liveStage: document.getElementById('liveStage'),
    liveCharDisplay: document.getElementById('liveCharDisplay'),
    liveStateHint: document.getElementById('liveStateHint'),
    rawPacketBadge: document.getElementById('rawPacketBadge'),

    flowViewport: document.getElementById('flowViewport'),
    flowEmptyState: document.getElementById('flowEmptyState'),
    flowTokens: document.getElementById('flowTokens'),
    flowSentence: document.getElementById('flowSentence'),
    flowStats: document.getElementById('flowStats'),

    addSpaceBtn: document.getElementById('addSpaceBtn'),
    backspaceBtn: document.getElementById('backspaceBtn'),
    speakBtn: document.getElementById('speakBtn'),
    copyBtn: document.getElementById('copyBtn'),
    clearBtn: document.getElementById('clearBtn'),

    bluetoothModal: document.getElementById('bluetoothModal'),
    closeBluetoothBtn: document.getElementById('closeBluetoothBtn'),
    btSupportNotice: document.getElementById('btSupportNotice'),
    scanBleBtn: document.getElementById('scanBleBtn'),
    btDeviceList: document.getElementById('btDeviceList'),
    bleServiceInput: document.getElementById('bleServiceInput'),
    bleCharInput: document.getElementById('bleCharInput'),

    toast: document.getElementById('toast'),
  };

  let toastTimer = null;
  let lastRenderedLetterCount = 0;
  let lastLiveSignRendered = '';

  const decoder = new window.CynoDecoder(renderDecoderState);

  const bluetooth = new window.CynoBluetooth({
    onData: (chunk) => decoder.pushChunk(chunk),
    onStatusChange: renderConnectionStatus,
    onError: (err) => showToast(err.message || 'Bluetooth error'),
  });

  function init() {
    syncBleInputs();
    bindEvents();
    renderDecoderState(decoder.getSnapshot());
    renderConnectionStatus({ status: bluetooth.status, deviceName: '' });
  }

  function syncBleInputs() {
    const uuids = bluetooth.loadSavedUuids();
    els.bleServiceInput.value = uuids.serviceUuid;
    els.bleCharInput.value = uuids.charUuid;
  }

  function bindEvents() {
    els.openBluetoothBtn.addEventListener('click', openBluetoothModal);
    els.closeBluetoothBtn.addEventListener('click', closeBluetoothModal);
    els.bluetoothModal.addEventListener('click', (e) => {
      if (e.target === els.bluetoothModal) closeBluetoothModal();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && els.bluetoothModal.classList.contains('is-open')) {
        closeBluetoothModal();
      }
    });

    els.scanBleBtn.addEventListener('click', handleScanBluetooth);

    els.addSpaceBtn.addEventListener('click', () => decoder.addSpace());
    els.backspaceBtn.addEventListener('click', () => decoder.backspace());
    els.clearBtn.addEventListener('click', () => {
      decoder.clear();
      showToast('Cleared decoded flow');
    });
    els.copyBtn.addEventListener('click', handleCopyText);
    els.speakBtn.addEventListener('click', handleSpeakText);
  }

  function renderConnectionStatus({ status, deviceName }) {
    els.connectionStatus.classList.remove('is-connected', 'is-demo');
    els.openBluetoothBtn.classList.remove('btn-connected', 'btn-primary');

    if (status === 'connected') {
      els.connectionStatus.classList.add('is-connected');
      els.connectionLabel.textContent = deviceName || 'Connected';
      els.openBluetoothBtn.classList.add('btn-connected');
      els.connectBtnText.textContent = 'Bluetooth Connected';
    } else if (status === 'connecting') {
      els.connectionLabel.textContent = 'Connecting...';
      els.openBluetoothBtn.classList.add('btn-primary');
      els.connectBtnText.textContent = 'Connecting...';
    } else if (status === 'demo') {
      els.connectionStatus.classList.add('is-demo');
      els.connectionLabel.textContent = 'Virtual ESP32';
      els.openBluetoothBtn.classList.add('btn-connected');
      els.connectBtnText.textContent = 'Demo Active';
    } else {
      els.connectionLabel.textContent = 'Disconnected';
      els.openBluetoothBtn.classList.add('btn-primary');
      els.connectBtnText.textContent = 'Connect Bluetooth';
    }
  }

  function renderDecoderState(state) {
    els.rawPacketBadge.textContent = `Raw: ${state.lastRawToken || '—'}`;

    const isControlAction = state.lastAction === 'interval' ||
      state.lastAction === 'space' ||
      state.lastAction === 'backspace';

    els.liveStage.classList.toggle('has-sign', Boolean(state.liveSign) || isControlAction);
    els.liveStage.classList.toggle('is-interval', isControlAction);

    if (state.lastAction === 'interval') {
      els.liveCharDisplay.textContent = '✓';
      els.liveCharDisplay.classList.remove('is-empty');
      els.liveStateHint.textContent = 'Interval received — show next sign';
    } else if (state.lastAction === 'space') {
      els.liveCharDisplay.textContent = '␣';
      els.liveCharDisplay.classList.remove('is-empty');
      els.liveStateHint.textContent = 'Space added';
    } else if (state.lastAction === 'backspace') {
      els.liveCharDisplay.textContent = '⌫';
      els.liveCharDisplay.classList.remove('is-empty');
      els.liveStateHint.textContent = 'Last letter removed';
    } else if (state.liveSign) {
      els.liveCharDisplay.textContent = state.liveSign;
      els.liveCharDisplay.classList.remove('is-empty');
      if (state.liveSign !== lastLiveSignRendered) {
        els.liveCharDisplay.classList.remove('bump');
        void els.liveCharDisplay.offsetWidth;
        els.liveCharDisplay.classList.add('bump');
      }
      els.liveStateHint.textContent = state.pendingSign
        ? `Holding "${state.pendingSign}" — waiting for interval`
        : 'Show next gesture';
    } else {
      els.liveCharDisplay.textContent = 'Waiting for ESP32';
      els.liveCharDisplay.classList.add('is-empty');
      els.liveStateHint.textContent = bluetooth.status === 'disconnected'
        ? 'Connect via Bluetooth or open device list'
        : 'Listening to ESP32 sensor stream...';
    }

    lastLiveSignRendered = state.liveSign;

    els.flowStats.textContent = `${state.charCount} ${state.charCount === 1 ? 'letter' : 'letters'} · ${state.words} ${state.words === 1 ? 'word' : 'words'}`;

    const hasLetters = state.letters.length > 0;
    els.flowEmptyState.hidden = hasLetters;
    els.flowTokens.hidden = !hasLetters;
    els.flowSentence.hidden = !hasLetters;

    if (hasLetters) {
      renderFlowTokens(state.letters);
      els.flowSentence.textContent = state.sentence;
      els.flowViewport.scrollTop = els.flowViewport.scrollHeight;
    } else {
      els.flowTokens.innerHTML = '';
      els.flowSentence.textContent = '';
      lastRenderedLetterCount = 0;
    }
  }

  function renderFlowTokens(letters) {
    if (letters.length < lastRenderedLetterCount) {
      els.flowTokens.innerHTML = '';
      lastRenderedLetterCount = 0;
    }

    const existingCursor = els.flowTokens.querySelector('.flow-cursor');
    if (existingCursor) existingCursor.remove();

    const prevLatest = els.flowTokens.querySelector('.flow-letter.is-latest');
    if (prevLatest) prevLatest.classList.remove('is-latest');

    for (let i = lastRenderedLetterCount; i < letters.length; i += 1) {
      const ch = letters[i];
      const chip = document.createElement('span');
      chip.className = ch === ' ' ? 'flow-letter is-space' : 'flow-letter';
      chip.textContent = ch === ' ' ? '·' : ch;
      if (ch === ' ') {
        chip.setAttribute('aria-label', 'space');
      }
      els.flowTokens.appendChild(chip);
    }

    const tokenEls = els.flowTokens.querySelectorAll('.flow-letter');
    if (tokenEls.length > 0) {
      tokenEls[tokenEls.length - 1].classList.add('is-latest');
    }

    const cursor = document.createElement('span');
    cursor.className = 'flow-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    els.flowTokens.appendChild(cursor);

    lastRenderedLetterCount = letters.length;
  }

  async function openBluetoothModal() {
    els.bluetoothModal.hidden = false;
    requestAnimationFrame(() => {
      els.bluetoothModal.classList.add('is-open');
    });
    await refreshBluetoothDeviceList();
  }

  function closeBluetoothModal() {
    els.bluetoothModal.classList.remove('is-open');
    setTimeout(() => {
      if (!els.bluetoothModal.classList.contains('is-open')) {
        els.bluetoothModal.hidden = true;
      }
    }, 260);
  }

  async function refreshBluetoothDeviceList() {
    const supported = bluetooth.isSupported();
    const isSecure = window.isSecureContext;

    if (!supported) {
      els.btSupportNotice.hidden = false;
      els.btSupportNotice.className = 'notice-box is-warning';
      els.btSupportNotice.textContent =
        'This browser does not support Web Bluetooth. On mobile, deploy to Vercel (HTTPS) and open in Google Chrome (Android) or Bluefy (iOS). You can still test with the Virtual ESP32 Simulator below.';
      els.scanBleBtn.disabled = true;
    } else if (!isSecure) {
      els.btSupportNotice.hidden = false;
      els.btSupportNotice.className = 'notice-box is-warning';
      els.btSupportNotice.textContent =
        'Web Bluetooth requires HTTPS (provided automatically on Vercel) or localhost.';
      els.scanBleBtn.disabled = true;
    } else {
      els.btSupportNotice.hidden = false;
      els.btSupportNotice.className = 'notice-box';
      els.btSupportNotice.textContent =
        'Tap "Scan & Show Nearby Bluetooth List" to open your device\'s Bluetooth picker and select your ESP32.';
      els.scanBleBtn.disabled = false;
    }

    els.btDeviceList.innerHTML = '';

    if (bluetooth.status === 'connected' && bluetooth.device) {
      els.btDeviceList.appendChild(createDeviceRow({
        name: bluetooth.deviceName,
        sub: 'ESP32 BLE · Connected & streaming',
        active: true,
        actionLabel: 'Disconnect',
        onAction: async () => {
          await bluetooth.disconnect();
          await refreshBluetoothDeviceList();
          showToast('Disconnected from Bluetooth');
        },
      }));
    }

    const knownDevices = await bluetooth.getKnownDevices();
    knownDevices.forEach((dev) => {
      if (bluetooth.device && dev.id === bluetooth.device.id && bluetooth.status === 'connected') {
        return;
      }
      els.btDeviceList.appendChild(createDeviceRow({
        name: dev.name || 'Paired ESP32 Device',
        sub: `Paired BLE device · ID ${dev.id.slice(0, 8)}...`,
        active: false,
        actionLabel: 'Connect',
        onAction: async () => {
          try {
            await bluetooth.connectToDevice(
              dev,
              els.bleServiceInput.value,
              els.bleCharInput.value
            );
            closeBluetoothModal();
            showToast(`Connected to ${dev.name || 'ESP32'}`);
          } catch (err) {
            showToast(err.message || 'Could not reconnect to device');
          }
        },
      }));
    });

    const isDemo = bluetooth.status === 'demo';
    els.btDeviceList.appendChild(createDeviceRow({
      name: 'Cyno Virtual ESP32 (Demo)',
      sub: isDemo
        ? 'Streaming simulated flex-sensor letters + interval sign'
        : 'Test continuous sign stream & interval flow without hardware',
      active: isDemo,
      actionLabel: isDemo ? 'Stop Demo' : 'Connect Demo',
      onAction: () => {
        if (isDemo) {
          bluetooth.disconnect();
          showToast('Demo stopped');
        } else {
          bluetooth.startDemo();
          closeBluetoothModal();
          showToast('Virtual ESP32 connected');
        }
        refreshBluetoothDeviceList();
      },
    }));
  }

  function createDeviceRow({ name, sub, active, actionLabel, onAction }) {
    const row = document.createElement('div');
    row.className = active ? 'device-item is-active' : 'device-item';

    const info = document.createElement('div');
    info.className = 'device-info';

    const title = document.createElement('div');
    title.className = 'device-name';
    title.textContent = name;

    const subtitle = document.createElement('div');
    subtitle.className = 'device-sub';
    subtitle.textContent = sub;

    info.appendChild(title);
    info.appendChild(subtitle);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = active ? 'btn btn-soft btn-sm' : 'btn btn-outline btn-sm';
    btn.textContent = actionLabel;
    btn.addEventListener('click', onAction);

    row.appendChild(info);
    row.appendChild(btn);
    return row;
  }

  async function handleScanBluetooth() {
    try {
      const device = await bluetooth.scanAndConnect(
        els.bleServiceInput.value,
        els.bleCharInput.value
      );
      closeBluetoothModal();
      showToast(`Connected to ${device.name || 'ESP32'}`);
    } catch (err) {
      if (err && err.name === 'NotFoundError') {
        showToast('No Bluetooth device selected');
        return;
      }
      showToast(err.message || 'Bluetooth connection failed');
    }
  }

  async function handleCopyText() {
    const text = decoder.getSentence().trim();
    if (!text) {
      showToast('Nothing to copy yet');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('Copied decoded text');
    } catch {
      showToast('Copy failed — select text manually');
    }
  }

  function handleSpeakText() {
    const text = decoder.getSentence().trim();
    if (!text) {
      showToast('Decode some letters first');
      return;
    }
    if (!('speechSynthesis' in window)) {
      showToast('Speech output not supported in this browser');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
    showToast('Speaking decoded text');
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('is-visible');
    }, 2600);
  }

  init();
})();
