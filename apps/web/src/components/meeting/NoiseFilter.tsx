"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocalParticipant } from "@livekit/components-react";
import type { AudioProcessorOptions, LocalAudioTrack, Track, TrackProcessor } from "livekit-client";

const STORAGE_KEY = "hibur.noise";

export const noiseFilterSupported = () =>
  typeof window !== "undefined" && typeof AudioWorkletNode !== "undefined" && typeof AudioContext !== "undefined";

/** Lazy-loaded so the noise-removal code is only downloaded by people who use it */
const loadLib = () => import("@sapphi-red/web-noise-suppressor");
let wasm: Promise<ArrayBuffer> | null = null;

/**
 * Removes background noise (keyboard, fans, dogs…) from my microphone before it is sent,
 * with RNNoise running in my own browser. Nothing is sent to any other service.
 */
class RnnoiseProcessor implements TrackProcessor<Track.Kind.Audio, AudioProcessorOptions> {
  name = "hibur-rnnoise";
  processedTrack?: MediaStreamTrack;
  private ctx?: AudioContext;
  private node?: AudioWorkletNode & { destroy(): void };
  private source?: MediaStreamAudioSourceNode;

  async init(opts: AudioProcessorOptions) {
    await this.setup(opts.track);
  }

  async restart(opts: AudioProcessorOptions) {
    await this.destroy();
    await this.setup(opts.track);
  }

  private async setup(track: MediaStreamTrack) {
    const lib = await loadLib();
    wasm ??= lib.loadRnnoise({ url: "/noise/rnnoise.wasm", simdUrl: "/noise/rnnoise_simd.wasm" });
    // RNNoise works at 48 kHz, so it gets its own audio context at that rate
    const ctx = new AudioContext({ sampleRate: 48_000 });
    await ctx.audioWorklet.addModule("/noise/rnnoise-worklet.js");
    const node = new lib.RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary: await wasm });
    const source = ctx.createMediaStreamSource(new MediaStream([track]));
    const dest = ctx.createMediaStreamDestination();
    source.connect(node).connect(dest);
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    this.ctx = ctx;
    this.node = node;
    this.source = source;
    this.processedTrack = dest.stream.getAudioTracks()[0];
  }

  async destroy() {
    this.source?.disconnect();
    this.node?.disconnect();
    this.node?.destroy();
    await this.ctx?.close().catch(() => {});
    this.ctx = this.node = this.source = this.processedTrack = undefined;
  }
}

/** Applies my noise-removal choice (remembered in this browser) to my microphone */
export function useNoiseFilter() {
  const { microphoneTrack } = useLocalParticipant();
  const [enabled, setEnabledState] = useState(false);
  const [active, setActive] = useState(false);
  const supported = noiseFilterSupported();

  useEffect(() => {
    setEnabledState(localStorage.getItem(STORAGE_KEY) === "1");
  }, []);

  const track = microphoneTrack?.track as LocalAudioTrack | undefined;

  useEffect(() => {
    if (!track || !supported) return;
    let cancelled = false;
    (async () => {
      try {
        const current = track.getProcessor();
        if (enabled && current?.name !== "hibur-rnnoise") {
          await track.setProcessor(new RnnoiseProcessor());
        } else if (!enabled && current) {
          await track.stopProcessor();
        }
        if (!cancelled) setActive(enabled);
      } catch (e) {
        console.warn("noise filter failed", e);
        if (!cancelled) setActive(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [track, enabled, supported]);

  const setEnabled = useCallback((on: boolean) => {
    setEnabledState(on);
    try {
      localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);

  return { enabled, active, supported, setEnabled };
}
