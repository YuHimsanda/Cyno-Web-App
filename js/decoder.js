/* ======= CYNO SIGN LANGUAGE INTERVAL DECODER ======= */
(function (global) {
  'use strict';

  const INTERVAL_TOKEN = '1';
  const SPACE_TOKEN = '2';
  const BACKSPACE_TOKEN = '3';

  class SignDecoder {
    constructor(onChange) {
      this.onChange = typeof onChange === 'function' ? onChange : () => {};

      this.buffer = '';
      this.flushTimer = null;

      this.letters = [];
      this.liveSign = '';
      this.lastRawToken = '';
      this.lastAction = 'idle'; // 'idle' | 'sign' | 'interval' | 'space' | 'backspace'

      // Edge-triggered latches so continuous ESP32 output triggers once per gesture
      this.pendingSign = '';
      this.intervalLatched = false;
      this.spaceLatched = false;
      this.backspaceLatched = false;
    }

    /**
     * Accepts raw UTF-8 text chunks coming from ESP32 BLE notifications.
     * Supports both newline-delimited lines ("A\n") and single-packet tokens ("A").
     */
    pushChunk(chunk) {
      if (!chunk) return;
      this.buffer += chunk;

      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }

      if (this.buffer.includes('\n') || this.buffer.includes('\r')) {
        const parts = this.buffer.split(/\r?\n/);
        this.buffer = parts.pop() || '';
        for (const part of parts) {
          this.processRawToken(part);
        }
        return;
      }

      // Flush standalone BLE notifications quickly when ESP32 omits '\n'
      this.flushTimer = setTimeout(() => {
        const remaining = this.buffer;
        this.buffer = '';
        this.flushTimer = null;
        if (remaining) {
          this.processRawToken(remaining);
        }
      }, 35);
    }

    processRawToken(raw) {
      const cleaned = raw.replace(/\0/g, '').trim();
      if (!cleaned) return;

      this.lastRawToken = cleaned;

      if (cleaned === INTERVAL_TOKEN) {
        this.handleIntervalSignal();
        this.emit();
        return;
      }

      if (cleaned === SPACE_TOKEN) {
        this.handleSpaceSignal();
        this.emit();
        return;
      }

      if (cleaned === BACKSPACE_TOKEN) {
        this.handleBackspaceSignal();
        this.emit();
        return;
      }

      this.intervalLatched = false;
      this.spaceLatched = false;
      this.backspaceLatched = false;
      this.liveSign = cleaned;
      this.pendingSign = cleaned;
      this.lastAction = 'sign';

      this.emit();
    }

    handleIntervalSignal() {
      this.spaceLatched = false;
      this.backspaceLatched = false;
      this.lastAction = 'interval';

      if (!this.intervalLatched && this.pendingSign) {
        this.commitToken(this.pendingSign);
        this.pendingSign = '';
      }
      this.intervalLatched = true;
    }

    handleSpaceSignal() {
      this.intervalLatched = false;
      this.backspaceLatched = false;
      this.lastAction = 'space';

      if (!this.spaceLatched) {
        this.commitToken(' ');
        this.pendingSign = '';
        this.spaceLatched = true;
      }
    }

    handleBackspaceSignal() {
      this.intervalLatched = false;
      this.spaceLatched = false;
      this.lastAction = 'backspace';

      if (!this.backspaceLatched) {
        if (this.letters.length > 0) {
          this.letters.pop();
        }
        this.pendingSign = '';
        this.backspaceLatched = true;
      }
    }

    commitToken(token) {
      if (token === ' ') {
        const last = this.letters[this.letters.length - 1];
        if (!last || last === ' ') return;
      }
      this.letters.push(token);
    }

    addSpace() {
      this.commitToken(' ');
      this.emit();
    }

    backspace() {
      if (this.letters.length === 0) return;
      this.letters.pop();
      this.emit();
    }

    clear() {
      this.letters = [];
      this.pendingSign = '';
      this.liveSign = '';
      this.lastRawToken = '';
      this.lastAction = 'idle';
      this.intervalLatched = false;
      this.spaceLatched = false;
      this.backspaceLatched = false;
      this.emit();
    }

    getSentence() {
      return this.letters.join('');
    }

    getSnapshot() {
      const sentence = this.getSentence();
      const words = sentence.trim() ? sentence.trim().split(/\s+/).length : 0;
      const charCount = this.letters.filter((ch) => ch !== ' ').length;

      return {
        letters: [...this.letters],
        sentence,
        words,
        charCount,
        liveSign: this.liveSign,
        pendingSign: this.pendingSign,
        lastRawToken: this.lastRawToken,
        lastAction: this.lastAction,
      };
    }

    emit() {
      this.onChange(this.getSnapshot());
    }
  }

  global.CynoDecoder = SignDecoder;
})(window);
