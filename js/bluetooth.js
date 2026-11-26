/* ======= CYNO WEB BLUETOOTH & DEMO MANAGER ======= */
(function (global) {
  'use strict';

  const UUID_STORAGE_KEY = 'cyno_ble_uuids_v1';

  // Common ESP32 BLE service UUIDs (Nordic UART, HM-10/ESP32 Serial, Arduino BLE default)
  const COMMON_SERVICE_UUIDS = [
    '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
    '0000ffe0-0000-1000-8000-00805f9b34fb',
    '4fafc201-1fb5-459e-8fcc-c5c9c331914b',
  ];

  class BluetoothManager {
    constructor({ onData, onStatusChange, onError }) {
      this.onData = onData || (() => {});
      this.onStatusChange = onStatusChange || (() => {});
      this.onError = onError || (() => {});

      this.device = null;
      this.server = null;
      this.characteristic = null;
      this.decoder = new TextDecoder('utf-8');
      this.demoTimer = null;
      this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'demo'
      this.deviceName = '';

      this.boundNotifyHandler = this.handleNotification.bind(this);
      this.boundDisconnectHandler = this.handleDisconnected.bind(this);
    }

    isSupported() {
      return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
    }

    loadSavedUuids() {
      const defaults = {
        serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
        charUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
      };
      try {
        const saved = JSON.parse(localStorage.getItem(UUID_STORAGE_KEY) || '{}');
        return {
          serviceUuid: (saved.serviceUuid || defaults.serviceUuid).trim().toLowerCase(),
          charUuid: (saved.charUuid !== undefined ? saved.charUuid : defaults.charUuid).trim().toLowerCase(),
        };
      } catch {
        return defaults;
      }
    }

    saveUuids(serviceUuid, charUuid) {
      try {
        localStorage.setItem(UUID_STORAGE_KEY, JSON.stringify({
          serviceUuid: (serviceUuid || '').trim().toLowerCase(),
          charUuid: (charUuid || '').trim().toLowerCase(),
        }));
      } catch {
        // Ignore storage errors
      }
    }

    async getKnownDevices() {
      if (!this.isSupported() || typeof navigator.bluetooth.getDevices !== 'function') {
        return [];
      }
      try {
        return await navigator.bluetooth.getDevices();
      } catch {
        return [];
      }
    }

    buildOptionalServices(customServiceUuid) {
      const set = new Set(COMMON_SERVICE_UUIDS);
      if (customServiceUuid) {
        set.add(customServiceUuid.trim().toLowerCase());
      }
      return Array.from(set);
    }

    async scanAndConnect(serviceUuid, charUuid) {
      if (!this.isSupported()) {
        throw new Error('Web Bluetooth is not supported in this browser. Use Chrome on Android/Desktop or Bluefy on iOS over HTTPS.');
      }

      this.stopDemo();
      this.saveUuids(serviceUuid, charUuid);

      const optionalServices = this.buildOptionalServices(serviceUuid);
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices,
      });

      await this.connectToDevice(device, serviceUuid, charUuid);
      return device;
    }

    async connectToDevice(device, serviceUuid, charUuid) {
      if (!device) return;
      this.stopDemo();
      await this.disconnectBleOnly();

      this.device = device;
      this.deviceName = device.name || 'ESP32 Device';
      this.setStatus('connecting', this.deviceName);

      try {
        device.addEventListener('gattserverdisconnected', this.boundDisconnectHandler);
        this.server = await device.gatt.connect();

        const targetChar = await this.findNotifyCharacteristic(this.server, serviceUuid, charUuid);
        if (!targetChar) {
          throw new Error('Connected to device, but no BLE Notify characteristic was found. Check the Service UUID in settings.');
        }

        this.characteristic = targetChar;
        this.characteristic.addEventListener('characteristicvaluechanged', this.boundNotifyHandler);
        await this.characteristic.startNotifications();

        this.setStatus('connected', this.deviceName);
      } catch (err) {
        await this.disconnectBleOnly();
        this.setStatus('disconnected', '');
        throw err;
      }
    }

    async findNotifyCharacteristic(server, preferredServiceUuid, preferredCharUuid) {
      const candidateServiceUuids = this.buildOptionalServices(preferredServiceUuid);

      // 1. Try preferred service first
      if (preferredServiceUuid) {
        try {
          const service = await server.getPrimaryService(preferredServiceUuid.trim().toLowerCase());
          const found = await this.pickCharacteristicFromService(service, preferredCharUuid);
          if (found) return found;
        } catch {
          // Fall through to scanning other candidate services
        }
      }

      // 2. Try all primary services available on the device
      try {
        const services = await server.getPrimaryServices();
        for (const service of services) {
          const found = await this.pickCharacteristicFromService(service, preferredCharUuid);
          if (found) return found;
        }
      } catch {
        // Fallback: probe common ESP32 UUIDs individually
        for (const uuid of candidateServiceUuids) {
          try {
            const service = await server.getPrimaryService(uuid);
            const found = await this.pickCharacteristicFromService(service, preferredCharUuid);
            if (found) return found;
          } catch {
            // Continue probing
          }
        }
      }

      return null;
    }

    async pickCharacteristicFromService(service, preferredCharUuid) {
      if (preferredCharUuid) {
        try {
          const exactChar = await service.getCharacteristic(preferredCharUuid.trim().toLowerCase());
          if (exactChar.properties.notify || exactChar.properties.indicate) {
            return exactChar;
          }
        } catch {
          // Continue to auto-detect
        }
      }

      const chars = await service.getCharacteristics();
      return chars.find((c) => c.properties.notify || c.properties.indicate) || null;
    }

    handleNotification(event) {
      const value = event.target.value;
      if (!value) return;
      const text = this.decoder.decode(value);
      this.onData(text);
    }

    handleDisconnected() {
      this.cleanupListeners();
      this.setStatus('disconnected', '');
      this.onError(new Error('Bluetooth device disconnected.'));
    }

    cleanupListeners() {
      if (this.characteristic) {
        this.characteristic.removeEventListener('characteristicvaluechanged', this.boundNotifyHandler);
      }
      if (this.device) {
        this.device.removeEventListener('gattserverdisconnected', this.boundDisconnectHandler);
      }
      this.characteristic = null;
      this.server = null;
    }

    async disconnectBleOnly() {
      this.cleanupListeners();
      if (this.device && this.device.gatt && this.device.gatt.connected) {
        this.device.gatt.disconnect();
      }
    }

    async disconnect() {
      this.stopDemo();
      await this.disconnectBleOnly();
      this.device = null;
      this.deviceName = '';
      this.setStatus('disconnected', '');
    }

    startDemo() {
      this.disconnectBleOnly();
      this.stopDemo();

      this.deviceName = 'Cyno Virtual ESP32';
      this.setStatus('demo', this.deviceName);

      // 1 = interval, 2 = space, 3 = backspace
      const script = [
        'H', 'H', 'H', '1',
        'E', 'E', '1',
        'L', 'L', '1',
        'L', 'L', '1',
        'O', 'O', 'O', '1',
        '2',
        'C', 'C', '1',
        'Y', 'Y', '1',
        'N', 'N', '1',
        'O', 'O', '1',
      ];
      let index = 0;

      this.demoTimer = setInterval(() => {
        const packet = script[index];
        this.onData(packet + '\n');
        index = (index + 1) % script.length;
      }, 520);
    }

    stopDemo() {
      if (this.demoTimer) {
        clearInterval(this.demoTimer);
        this.demoTimer = null;
      }
    }

    setStatus(status, deviceName) {
      this.status = status;
      this.deviceName = deviceName || '';
      this.onStatusChange({ status, deviceName: this.deviceName });
    }
  }

  global.CynoBluetooth = BluetoothManager;
})(window);
