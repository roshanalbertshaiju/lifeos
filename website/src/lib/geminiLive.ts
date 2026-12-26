export type LiveSessionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'speaking'
  | 'muted'
  | 'error'
  | 'closed';

export interface LiveTranscriptTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

export interface LiveCaptionState {
  user: string;
  assistant: string;
}

export interface LiveToolCallRequest {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface GeminiLiveSessionCallbacks {
  onStateChange?: (state: LiveSessionState) => void;
  onLevels?: (levels: { input: number; output: number }) => void;
  onLiveCaption?: (caption: LiveCaptionState) => void;
  onTranscriptTurn?: (turn: LiveTranscriptTurn) => void;
  onToolCall?: (call: LiveToolCallRequest) => Promise<Record<string, unknown>>;
  onAutoHangup?: () => void;
  onStreamingChange?: (streaming: boolean) => void;
  onNotice?: (message: string) => void;
  onError?: (message: string) => void;
  onClose?: (info: { code: number; reason: string; expected: boolean }) => void;
}

export interface GeminiLiveConnectOptions {
  token: string;
  model: string;
  apiVersion?: 'v1beta';
  callbacks?: GeminiLiveSessionCallbacks;
}

const INPUT_TARGET_SAMPLE_RATE = 16_000;
const OUTPUT_PCM_SAMPLE_RATE = 24_000;
const CHUNK_SAMPLES = 1_600; // 100ms at 16kHz
const VAD_RMS_THRESHOLD = 0.012; // Speech gate threshold (~-38 dBFS)
const VAD_PREROLL_CHUNKS = 3; // 300ms pre-roll so first syllable is never clipped
const VAD_HANGOVER_CHUNKS = 12; // 1.2s trailing pause window before audioStreamEnd

// Inline AudioWorklet processor to capture & resample microphone audio to 16kHz 16-bit PCM
const CAPTURE_WORKLET_SOURCE = `
class DailyOsPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.targetRate = (options.processorOptions && options.processorOptions.targetRate) || 16000;
    this.chunkSize = (options.processorOptions && options.processorOptions.chunkSize) || 1600;
    this.ratio = sampleRate / this.targetRate;
    this.phase = 0;
    this.buffer = new Int16Array(this.chunkSize);
    this.offset = 0;
    this.sumSq = 0;
    this.levelSamples = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) return true;
    const channel = input[0];

    for (let i = 0; i < channel.length; i++) {
      const s = channel[i];
      this.sumSq += s * s;
      this.levelSamples++;
    }

    let pos = this.phase;
    while (pos < channel.length) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = channel[idx];
      const s1 = idx + 1 < channel.length ? channel[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      this.buffer[this.offset++] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

      if (this.offset >= this.chunkSize) {
        const out = this.buffer;
        const rms = this.levelSamples > 0 ? Math.sqrt(this.sumSq / this.levelSamples) : 0;
        this.port.postMessage({ pcm: out.buffer, rms }, [out.buffer]);
        this.buffer = new Int16Array(this.chunkSize);
        this.offset = 0;
        this.sumSq = 0;
        this.levelSamples = 0;
      }
      pos += this.ratio;
    }
    this.phase = pos - channel.length;
    return true;
  }
}
registerProcessor('daily-os-pcm-capture', DailyOsPcmCaptureProcessor);
`;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function resampleFloat32ToInt16(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number,
): Int16Array {
  const ratio = inputSampleRate / targetSampleRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    out[i] = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
  }
  return out;
}

interface LiveServerMessagePayload {
  setupComplete?: Record<string, unknown>;
  goAway?: { timeLeft?: string };
  sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean };
  toolCall?: {
    functionCalls?: Array<{
      id?: string;
      name?: string;
      args?: Record<string, unknown>;
    }>;
  };
  toolCallCancellation?: {
    ids?: string[];
  };
  serverContent?: {
    modelTurn?: {
      parts?: Array<{
        text?: string;
        inlineData?: { data?: string; mimeType?: string };
      }>;
    };
    inputTranscription?: { text?: string; finished?: boolean };
    outputTranscription?: { text?: string; finished?: boolean };
    interrupted?: boolean;
    turnComplete?: boolean;
    generationComplete?: boolean;
  };
}

export class GeminiLiveVoiceSession {
  private ws: WebSocket | null = null;
  private micStream: MediaStream | null = null;
  private captureCtx: AudioContext | null = null;
  private playbackCtx: AudioContext | null = null;
  private playbackAnalyser: AnalyserNode | null = null;
  private playbackGain: GainNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlaybackTime = 0;
  private rafId: number | null = null;
  private analyserBins: Uint8Array<ArrayBuffer> | null = null;

  private workletLoaded = false;
  private audioPrepared = false;
  private state: LiveSessionState = 'idle';
  private muted = false;
  private ecoMicGate = true;
  private gateStreaming = false;
  private gateHangoverLeft = 0;
  private gatePreRoll: Uint8Array[] = [];
  private setupReady = false;
  private closingIntentionally = false;
  private hangupPending = false;
  private hangupTurnDone = false;
  private hangupHardTimer: number | null = null;
  private hangupTailTimer: number | null = null;
  private cancelledToolIds = new Set<string>();
  private latestInputLevel = 0;
  private userCaption = '';
  private assistantCaption = '';
  private callbacks: GeminiLiveSessionCallbacks;

  constructor(callbacks: GeminiLiveSessionCallbacks = {}) {
    this.callbacks = callbacks;
  }

  getState(): LiveSessionState {
    return this.state;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setEcoMicGate(enabled: boolean): void {
    if (this.ecoMicGate === enabled) return;
    this.ecoMicGate = enabled;
    if (!enabled) {
      this.gatePreRoll = [];
      this.gateHangoverLeft = 0;
      if (!this.muted && this.setupReady) {
        this.setGateStreaming(true);
      }
    } else if (this.gateStreaming) {
      this.gateHangoverLeft = 4;
    }
  }

  private setGateStreaming(active: boolean): void {
    if (this.gateStreaming === active) return;
    this.gateStreaming = active;
    this.callbacks.onStreamingChange?.(active);
  }

  /**
   * Acquires microphone + initializes AudioContexts & AudioWorklet module.
   * Can be invoked in parallel with fetching the backend ephemeral token to
   * cut Live Talk startup latency.
   */
  async prepareAudio(): Promise<void> {
    if (this.audioPrepared) return;

    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      const msg = 'Microphone capture is not supported in this browser.';
      this.setState('error');
      this.callbacks.onError?.(msg);
      throw new Error(msg);
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      if (this.closingIntentionally) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      this.micStream = stream;
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow mic access in your browser to use Live Talk.'
          : err instanceof DOMException && err.name === 'NotFoundError'
            ? 'No microphone was detected on this device.'
            : 'Unable to access your microphone.';
      this.setState('error');
      this.callbacks.onError?.(msg);
      throw new Error(msg);
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.captureCtx = new AudioCtx();
    this.playbackCtx = new AudioCtx({ sampleRate: OUTPUT_PCM_SAMPLE_RATE });
    if (this.captureCtx.state === 'suspended') {
      void this.captureCtx.resume().catch(() => {});
    }
    if (this.playbackCtx.state === 'suspended') {
      void this.playbackCtx.resume().catch(() => {});
    }

    this.playbackGain = this.playbackCtx.createGain();
    this.playbackGain.gain.value = 1;
    this.playbackAnalyser = this.playbackCtx.createAnalyser();
    this.playbackAnalyser.fftSize = 256;
    this.playbackAnalyser.smoothingTimeConstant = 0.75;
    this.analyserBins = new Uint8Array(new ArrayBuffer(this.playbackAnalyser.frequencyBinCount));
    this.playbackGain.connect(this.playbackAnalyser);
    this.playbackAnalyser.connect(this.playbackCtx.destination);

    // Preload AudioWorklet module while token fetch is still in flight;
    // if addModule fails (e.g. strict CSP), gracefully fall back to ScriptProcessorNode
    if (this.captureCtx.audioWorklet && !this.workletLoaded) {
      const blob = new Blob([CAPTURE_WORKLET_SOURCE], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      try {
        await this.captureCtx.audioWorklet.addModule(url);
        this.workletLoaded = true;
      } catch {
        this.workletLoaded = false;
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    if (this.closingIntentionally) {
      this.teardown('closed');
      return;
    }

    this.audioPrepared = true;
  }

  async connect(options: GeminiLiveConnectOptions): Promise<void> {
    if (options.callbacks) {
      this.callbacks = options.callbacks;
    }
    this.closingIntentionally = false;
    this.hangupPending = false;
    this.hangupTurnDone = false;
    this.cancelledToolIds.clear();
    this.clearHangupTimers();
    this.setupReady = false;
    this.muted = false;
    this.gateStreaming = false;
    this.gateHangoverLeft = 0;
    this.gatePreRoll = [];
    this.userCaption = '';
    this.assistantCaption = '';
    this.setState('connecting');

    // 1. Ensure microphone & audio contexts are ready (instant if prepareAudio() already ran)
    await this.prepareAudio();

    // 2. Connect directly to Gemini Live API constrained endpoint using ephemeral token
    const apiVersion = options.apiVersion ?? 'v1beta';
    const wsUrl =
      `wss://generativelanguage.googleapis.com/ws/` +
      `google.ai.generativelanguage.${apiVersion}.GenerativeService.BidiGenerateContentConstrained` +
      `?access_token=${encodeURIComponent(options.token)}`;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      const setupTimeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          const msg = 'Timed out connecting to Gemini Live. Please try again.';
          this.callbacks.onError?.(msg);
          this.teardown('error');
          reject(new Error(msg));
        }
      }, 15_000);

      ws.onopen = () => {
        // Ephemeral token locks model, systemInstruction, voice & transcription server-side.
        const modelPath = options.model.startsWith('models/')
          ? options.model
          : `models/${options.model}`;
        ws.send(JSON.stringify({ setup: { model: modelPath } }));
      };

      ws.onmessage = (event) => {
        void this.handleRawMessage(event.data, () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(setupTimeout);
            void this.startMicrophonePipeline()
              .then(() => {
                this.startMeterLoop();
                this.setState(this.muted ? 'muted' : 'listening');
                resolve();
              })
              .catch((micErr) => {
                const msg =
                  micErr instanceof Error
                    ? micErr.message
                    : 'Failed to initialize audio capture pipeline.';
                this.callbacks.onError?.(msg);
                this.teardown('error');
                reject(micErr);
              });
          }
        }).catch(() => undefined);
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(setupTimeout);
          const msg = 'Could not connect to Gemini Live WebSocket.';
          this.callbacks.onError?.(msg);
          this.teardown('error');
          reject(new Error(msg));
        }
      };

      ws.onclose = (ev) => {
        window.clearTimeout(setupTimeout);
        const expected = this.closingIntentionally || ev.code === 1000;
        this.flushPendingTranscripts();

        if (!settled) {
          settled = true;
          const reason = ev.reason || `Connection closed (${ev.code})`;
          this.callbacks.onError?.(reason);
          this.teardown('error');
          reject(new Error(reason));
          return;
        }

        if (!expected) {
          let friendly = ev.reason || `Live session disconnected (code ${ev.code}).`;
          if (ev.code === 1008 && friendly.toLowerCase().includes('inactivity')) {
            friendly = 'Session paused after 2 minutes of inactivity. Tap Reconnect to continue.';
          } else if (ev.code === 1006) {
            friendly = 'Connection dropped unexpectedly. Tap Reconnect to resume.';
          }
          this.callbacks.onError?.(friendly);
        }

        this.teardown(expected ? 'closed' : 'error');
        this.callbacks.onClose?.({ code: ev.code, reason: ev.reason, expected });
      };
    });
  }

  setMuted(nextMuted: boolean): void {
    if (this.muted === nextMuted) return;
    this.muted = nextMuted;
    if (this.micStream) {
      for (const track of this.micStream.getAudioTracks()) {
        track.enabled = !nextMuted;
      }
    }
    if (nextMuted) {
      this.latestInputLevel = 0;
      this.gatePreRoll = [];
      this.gateHangoverLeft = 0;
      if (this.gateStreaming || !this.ecoMicGate) {
        this.setGateStreaming(false);
        if (this.ws?.readyState === WebSocket.OPEN && this.setupReady) {
          this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
        }
      }
      if (this.activeSources.size === 0) {
        this.setState('muted');
      }
    } else if (this.activeSources.size === 0 && this.state !== 'error' && this.state !== 'closed') {
      this.setState('listening');
    }
  }

  sendText(text: string): void {
    const clean = text.trim();
    if (!clean || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.setupReady) return;
    this.flushUserCaption();
    this.callbacks.onTranscriptTurn?.({
      id: crypto.randomUUID(),
      role: 'user',
      text: clean,
      createdAt: new Date().toISOString(),
    });
    this.ws.send(JSON.stringify({ realtimeInput: { text: clean } }));
  }

  interruptPlayback(): void {
    this.clearAudioQueue();
    if (this.state === 'speaking') {
      this.setState(this.muted ? 'muted' : 'listening');
    }
  }

  /**
   * Gracefully hangs up after the AI finishes speaking its brief goodbye
   * (or after a short fallback timeout if no audio follows).
   */
  scheduleHangupAfterTurn(): void {
    if (this.hangupPending) return;
    this.hangupPending = true;
    this.hangupTurnDone = false;
    // Immediately mute mic so room noise cannot barge in and delay hang-up
    this.setMuted(true);
    this.clearHangupTimers();
    this.hangupHardTimer = window.setTimeout(() => {
      this.finishAutoHangup();
    }, 5_000);
  }

  disconnect(): void {
    this.closingIntentionally = true;
    this.clearHangupTimers();
    this.flushPendingTranscripts();
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      try {
        this.ws.close(1000, 'User ended live session');
      } catch {
        // ignore close errors
      }
    }
    this.teardown('closed');
  }

  private clearHangupTimers(): void {
    if (this.hangupHardTimer !== null) {
      window.clearTimeout(this.hangupHardTimer);
      this.hangupHardTimer = null;
    }
    if (this.hangupTailTimer !== null) {
      window.clearTimeout(this.hangupTailTimer);
      this.hangupTailTimer = null;
    }
  }

  private finishAutoHangup(): void {
    if (this.closingIntentionally) return;
    this.disconnect();
    this.callbacks.onAutoHangup?.();
  }

  private maybeCompleteHangupAfterAudio(delayMs = 260): void {
    if (!this.hangupPending || !this.hangupTurnDone || this.activeSources.size > 0) return;
    if (this.hangupTailTimer !== null) window.clearTimeout(this.hangupTailTimer);
    this.hangupTailTimer = window.setTimeout(() => {
      this.finishAutoHangup();
    }, delayMs);
  }

  private setState(next: LiveSessionState): void {
    if (this.state === next) return;
    this.state = next;
    this.callbacks.onStateChange?.(next);
  }

  private async handleRawMessage(rawData: unknown, onSetupComplete: () => void): Promise<void> {
    let text = '';
    if (typeof rawData === 'string') {
      text = rawData;
    } else if (rawData instanceof Blob) {
      text = await rawData.text();
    } else if (rawData instanceof ArrayBuffer) {
      text = new TextDecoder().decode(rawData);
    } else {
      return;
    }

    let msg: LiveServerMessagePayload;
    try {
      msg = JSON.parse(text) as LiveServerMessagePayload;
    } catch {
      return;
    }

    if (msg.setupComplete) {
      this.setupReady = true;
      onSetupComplete();
      return;
    }

    if (msg.goAway) {
      this.callbacks.onNotice?.(
        `Session refreshing soon${msg.goAway.timeLeft ? ` (${msg.goAway.timeLeft})` : ''}.`,
      );
    }

    if (msg.toolCallCancellation?.ids) {
      for (const id of msg.toolCallCancellation.ids) {
        this.cancelledToolIds.add(id);
      }
    }

    if (msg.toolCall?.functionCalls && msg.toolCall.functionCalls.length > 0) {
      void this.handleToolCalls(msg.toolCall.functionCalls);
    }

    const content = msg.serverContent;
    if (!content) return;

    if (content.interrupted) {
      this.clearAudioQueue();
      this.flushAssistantCaption();
      this.setState(this.muted ? 'muted' : 'listening');
    }

    // Input transcription (what the user said)
    if (content.inputTranscription?.text) {
      if (this.assistantCaption.trim()) {
        this.flushAssistantCaption();
      }
      this.userCaption += content.inputTranscription.text;
      this.emitLiveCaptions();
    }
    if (content.inputTranscription?.finished) {
      this.flushUserCaption();
    }

    // Output transcription (what Gemini Coach is saying)
    if (content.outputTranscription?.text) {
      if (this.userCaption.trim()) {
        this.flushUserCaption();
      }
      this.assistantCaption += content.outputTranscription.text;
      this.emitLiveCaptions();
    }
    if (content.outputTranscription?.finished) {
      this.flushAssistantCaption();
    }

    // Process ALL parts in modelTurn (may contain multiple audio chunks / text parts)
    if (content.modelTurn?.parts) {
      for (const part of content.modelTurn.parts) {
        if (part.inlineData?.data) {
          if (this.userCaption.trim()) {
            this.flushUserCaption();
          }
          this.enqueuePcm24kAudio(part.inlineData.data);
        }
      }
    }

    if (content.turnComplete) {
      this.flushPendingTranscripts();
      if (this.hangupPending) {
        this.hangupTurnDone = true;
        this.maybeCompleteHangupAfterAudio(this.activeSources.size === 0 ? 450 : 260);
      }
    }
  }

  private async handleToolCalls(
    functionCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>,
  ): Promise<void> {
    const functionResponses: Array<{
      id: string;
      name: string;
      response: Record<string, unknown>;
    }> = [];

    for (const fc of functionCalls) {
      const id = fc.id ?? crypto.randomUUID();
      const name = fc.name ?? '';
      if (!name || this.cancelledToolIds.has(id)) continue;

      let responsePayload: Record<string, unknown>;
      if (!this.callbacks.onToolCall) {
        responsePayload = { error: 'Tool execution is not enabled on this client.' };
      } else {
        try {
          responsePayload = await this.callbacks.onToolCall({
            id,
            name,
            args: fc.args ?? {},
          });
        } catch (err) {
          responsePayload = {
            error: err instanceof Error ? err.message : 'Tool execution failed.',
          };
        }
      }

      if (this.cancelledToolIds.has(id)) continue;
      functionResponses.push({
        id,
        name,
        response: responsePayload,
      });
    }

    if (
      functionResponses.length > 0 &&
      this.ws &&
      this.ws.readyState === WebSocket.OPEN &&
      !this.closingIntentionally
    ) {
      this.ws.send(
        JSON.stringify({
          toolResponse: {
            functionResponses,
          },
        }),
      );
    }
  }

  private emitLiveCaptions(): void {
    this.callbacks.onLiveCaption?.({
      user: this.userCaption.trim(),
      assistant: this.assistantCaption.trim(),
    });
  }

  private flushUserCaption(): void {
    const clean = this.userCaption.trim();
    if (!clean) return;
    this.userCaption = '';
    this.emitLiveCaptions();
    this.callbacks.onTranscriptTurn?.({
      id: crypto.randomUUID(),
      role: 'user',
      text: clean,
      createdAt: new Date().toISOString(),
    });
  }

  private flushAssistantCaption(): void {
    const clean = this.assistantCaption.trim();
    if (!clean) return;
    this.assistantCaption = '';
    this.emitLiveCaptions();
    this.callbacks.onTranscriptTurn?.({
      id: crypto.randomUUID(),
      role: 'assistant',
      text: clean,
      createdAt: new Date().toISOString(),
    });
  }

  private flushPendingTranscripts(): void {
    this.flushUserCaption();
    this.flushAssistantCaption();
  }

  private async startMicrophonePipeline(): Promise<void> {
    if (!this.captureCtx || !this.micStream) return;
    this.micSource = this.captureCtx.createMediaStreamSource(this.micStream);

    if (this.captureCtx.audioWorklet && this.workletLoaded) {

      const worklet = new AudioWorkletNode(this.captureCtx, 'daily-os-pcm-capture', {
        processorOptions: {
          targetRate: INPUT_TARGET_SAMPLE_RATE,
          chunkSize: CHUNK_SAMPLES,
        },
      });
      worklet.port.onmessage = (ev: MessageEvent<{ pcm: ArrayBuffer; rms: number }>) => {
        if (this.muted) {
          this.latestInputLevel = 0;
          return;
        }
        const rms = ev.data.rms ?? 0;
        this.latestInputLevel = Math.min(1, rms * 5.2);
        this.handleMicPcmChunk(new Uint8Array(ev.data.pcm), rms);
      };
      this.workletNode = worklet;
      this.micSource.connect(worklet);
      // Connect to a silent gain node so the audio graph pulls frames without echoing mic to speakers
      const silentGain = this.captureCtx.createGain();
      silentGain.gain.value = 0;
      worklet.connect(silentGain);
      silentGain.connect(this.captureCtx.destination);
      return;
    }

    // Fallback for browsers without AudioWorklet
    const processor = this.captureCtx.createScriptProcessor(4096, 1, 1);
    const inputRate = this.captureCtx.sampleRate;
    processor.onaudioprocess = (ev) => {
      if (this.muted) {
        this.latestInputLevel = 0;
        return;
      }
      const data = ev.inputBuffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < data.length; i++) sumSq += data[i]! * data[i]!;
      const rms = Math.sqrt(sumSq / data.length);
      this.latestInputLevel = Math.min(1, rms * 5.2);
      const pcm16 = resampleFloat32ToInt16(data, inputRate, INPUT_TARGET_SAMPLE_RATE);
      this.handleMicPcmChunk(new Uint8Array(pcm16.buffer), rms);
    };
    this.scriptNode = processor;
    this.micSource.connect(processor);
    const silentGain = this.captureCtx.createGain();
    silentGain.gain.value = 0;
    processor.connect(silentGain);
    silentGain.connect(this.captureCtx.destination);
  }

  private handleMicPcmChunk(bytes: Uint8Array, rms: number): void {
    if (!this.ecoMicGate) {
      this.setGateStreaming(true);
      this.sendPcmChunk(bytes);
      return;
    }

    const isSpeech = rms >= VAD_RMS_THRESHOLD;
    if (isSpeech) {
      if (!this.gateStreaming) {
        this.setGateStreaming(true);
        // Flush 300ms pre-roll so the first syllable is crisp and unclipped
        for (const buffered of this.gatePreRoll) {
          this.sendPcmChunk(buffered);
        }
        this.gatePreRoll = [];
      }
      this.gateHangoverLeft = VAD_HANGOVER_CHUNKS;
      this.sendPcmChunk(bytes);
      return;
    }

    if (this.gateStreaming) {
      if (this.gateHangoverLeft > 0) {
        this.gateHangoverLeft -= 1;
        this.sendPcmChunk(bytes);
      } else {
        this.setGateStreaming(false);
        if (this.ws?.readyState === WebSocket.OPEN && this.setupReady) {
          this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
        }
      }
      return;
    }

    // Standby (silence): hold only the last 300ms locally without burning audio tokens
    this.gatePreRoll.push(bytes);
    if (this.gatePreRoll.length > VAD_PREROLL_CHUNKS) {
      this.gatePreRoll.shift();
    }
  }

  private sendPcmChunk(bytes: Uint8Array): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.setupReady) return;
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          audio: {
            data: bytesToBase64(bytes),
            mimeType: `audio/pcm;rate=${INPUT_TARGET_SAMPLE_RATE}`,
          },
        },
      }),
    );
  }

  private enqueuePcm24kAudio(base64Data: string): void {
    if (!this.playbackCtx || !this.playbackGain) return;
    if (this.playbackCtx.state === 'suspended') {
      void this.playbackCtx.resume();
    }

    const bytes = base64ToUint8Array(base64Data);
    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (sampleCount === 0) return;

    const audioBuffer = this.playbackCtx.createBuffer(1, sampleCount, OUTPUT_PCM_SAMPLE_RATE);
    const channel = audioBuffer.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < sampleCount; i++) {
      channel[i] = view.getInt16(i * 2, true) / 32768;
    }

    const source = this.playbackCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.playbackGain);

    const now = this.playbackCtx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextPlaybackTime);
    this.nextPlaybackTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    if (this.state !== 'speaking' && this.state !== 'error' && this.state !== 'closed') {
      this.setState('speaking');
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && this.state === 'speaking') {
        this.setState(this.muted ? 'muted' : 'listening');
      }
      if (this.activeSources.size === 0 && this.hangupPending && this.hangupTurnDone) {
        this.maybeCompleteHangupAfterAudio(260);
      }
    };

    source.start(startAt);
  }

  private clearAudioQueue(): void {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeSources.clear();
    this.nextPlaybackTime = 0;
  }

  private startMeterLoop(): void {
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);

    const tick = () => {
      let outputLevel = 0;
      if (this.playbackAnalyser && this.analyserBins && this.activeSources.size > 0) {
        this.playbackAnalyser.getByteTimeDomainData(this.analyserBins);
        let sumSq = 0;
        for (let i = 0; i < this.analyserBins.length; i++) {
          const norm = (this.analyserBins[i]! - 128) / 128;
          sumSq += norm * norm;
        }
        outputLevel = Math.min(1, Math.sqrt(sumSq / this.analyserBins.length) * 4.5);
      }
      this.callbacks.onLevels?.({
        input: this.muted ? 0 : this.latestInputLevel,
        output: outputLevel,
      });
      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private teardown(finalState: 'closed' | 'error'): void {
    this.clearHangupTimers();
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.clearAudioQueue();

    try {
      if (this.workletNode) {
        this.workletNode.port.onmessage = null;
        this.workletNode.port.close();
        this.workletNode.disconnect();
      }
    } catch {
      // ignore
    }
    this.workletNode = null;

    try {
      if (this.scriptNode) {
        this.scriptNode.onaudioprocess = null;
        this.scriptNode.disconnect();
      }
    } catch {
      // ignore
    }
    this.scriptNode = null;

    try {
      this.micSource?.disconnect();
    } catch {
      // ignore
    }
    this.micSource = null;

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }

    if (this.captureCtx) {
      void this.captureCtx.close().catch(() => {});
      this.captureCtx = null;
    }
    if (this.playbackCtx) {
      void this.playbackCtx.close().catch(() => {});
      this.playbackCtx = null;
    }
    this.playbackAnalyser = null;
    this.playbackGain = null;
    this.analyserBins = null;

    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      this.ws = null;
    }

    this.setupReady = false;
    this.audioPrepared = false;
    this.workletLoaded = false;
    this.gatePreRoll = [];
    this.gateHangoverLeft = 0;
    this.setGateStreaming(false);
    this.latestInputLevel = 0;
    this.callbacks.onLevels?.({ input: 0, output: 0 });
    this.setState(finalState);
  }
}
