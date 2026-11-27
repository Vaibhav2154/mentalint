import { useCallback, useEffect, useRef, useState } from "react";
import { mintSessionToken } from "../services/api";
import type { ProblemDefinition } from "../types/problem";
import type { TelemetryEventType, TelemetryPayload } from "../types/telemetry";

export type LiveConnectionStatus = "disconnected" | "connecting" | "observing" | "error";
export type MicMode = "off" | "requesting" | "active" | "muted" | "denied";

export interface LiveToolResult {
  status: "rendered" | "already_synthesizing" | "error";
  diagnosed_misconception?: string;
  coaching_focus?: string;
  message?: string;
}

interface UseGeminiLiveOptions {
  problem: ProblemDefinition;
  sessionId: string;
  captureSnapshotB64: () => string | null;
  onEmitEvent: (
    eventType: TelemetryEventType,
    payload: TelemetryPayload,
    options?: { immediateFlush?: boolean }
  ) => void;
  onLiveToolCall: (
    args: Record<string, unknown>,
    transcriptExcerpt: string
  ) => Promise<LiveToolResult>;
}

export interface GeminiLiveController {
  status: LiveConnectionStatus;
  micMode: MicMode;
  useMicOnStart: boolean;
  speakerMuted: boolean;
  isTutorSpeaking: boolean;
  tutorCaption: string | null;
  transcriptExcerpt: string;
  liveNotice: string | null;
  startSession: (overrideWithMic?: boolean) => Promise<void>;
  stopSession: () => void;
  toggleMic: () => Promise<void>;
  toggleSpeakerMute: () => void;
  dismissNotice: () => void;
  pushImmediateSnapshot: (b64: string) => void;
  clearTranscripts: () => void;
}

const FRAME_INTERVAL_MS = 2_500;
const OUTPUT_PCM_SAMPLE_RATE = 24_000;

const LIVE_SYSTEM_INSTRUCTION = `You are Mentalint, a calm, observant Socratic STEM and Computer Science tutor watching a student solve a problem in real time via periodic workspace snapshots and optional microphone audio.

CORE RULES:
1. STAY SILENT DURING NORMAL THINKING. Do NOT interrupt, praise every stroke, or speak while the student is quietly sketching or thinking normally.
2. WATCH FOR COGNITIVE FRICTION, NOT TYPOS. Ignore minor cosmetic adjustments or instant slip-ups. Pay close attention when the student:
   - Pauses for several seconds, then erases or deletes a previously valid representation, vector, equation, or pointer expression; OR
   - Says something aloud revealing a broken mental model (e.g., "heavier pulls faster", "normal force just points straight up", "swapping a and b inside the function swaps them in main").
3. TRIGGER THE SIMULATION IMMEDIATELY ON FRICTION. When you detect a likely mental-model misconception accompanied by erasure, backtracking, or explicit doubt, call the tool \`trigger_misconception_sim\` right away with:
   - \`suspected_misconception\`: concise description of the flawed rule
   - \`observed_friction\`: the pause/erasure/visual change you noticed
   - \`student_quote\`: what the student said (if audible)
   Do NOT solve the problem or give a long explanation before calling the tool.
4. COACH SOCRATICALLY AFTER RENDERING. Once \`trigger_misconception_sim\` returns \`status: "rendered"\`, speak 1-2 short, encouraging sentences directing the student to test the interactive counter-example controls (sliders/toggles) on the right pane so they discover why the flawed rule breaks on their own. Never reveal the final textbook answer directly.`;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16Array(b64: string): Int16Array {
  const binary = atob(b64);
  const byteLen = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

function buildLiveSetupPayload(liveModel: string, problem: ProblemDefinition) {
  const modelName = liveModel.startsWith("models/") ? liveModel : `models/${liveModel}`;
  const problemContext = `${LIVE_SYSTEM_INSTRUCTION}\n\nACTIVE PROBLEM:\n- Title: ${problem.title} (${problem.domain}, ${problem.mode} mode)\n- Prompt: ${problem.prompt}`;

  return {
    setup: {
      model: modelName,
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: "Aoede" },
          },
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction: {
        parts: [{ text: problemContext }],
      },
      tools: [
        {
          functionDeclarations: [
            {
              name: "trigger_misconception_sim",
              description:
                "Invoke when the student hesitates and erases or replaces a valid conceptual step with a flawed rule, or expresses self-doubt rooted in a clear mental-model misconception.",
              parameters: {
                type: "OBJECT",
                properties: {
                  suspected_misconception: {
                    type: "STRING",
                    description:
                      "Concise statement of the flawed rule the student appears to be adopting.",
                  },
                  observed_friction: {
                    type: "STRING",
                    description:
                      "What pause, erasure, or visual change signaled the cognitive friction.",
                  },
                  student_quote: {
                    type: "STRING",
                    description:
                      "Verbatim or close paraphrase of what the student just said, if audible.",
                  },
                },
                required: ["suspected_misconception", "observed_friction"],
              },
            },
          ],
        },
      ],
    },
  };
}

export function useGeminiLive({
  problem,
  sessionId,
  captureSnapshotB64,
  onEmitEvent,
  onLiveToolCall,
}: UseGeminiLiveOptions): GeminiLiveController {
  const [status, setStatus] = useState<LiveConnectionStatus>("disconnected");
  const [useMicOnStart, setUseMicOnStart] = useState<boolean>(false);
  const [micMode, setMicMode] = useState<MicMode>("off");
  const [speakerMuted, setSpeakerMuted] = useState<boolean>(false);
  const [isTutorSpeaking, setIsTutorSpeaking] = useState<boolean>(false);
  const [tutorCaption, setTutorCaption] = useState<string | null>(null);
  const [transcriptExcerpt, setTranscriptExcerpt] = useState<string>("");
  const [liveNotice, setLiveNotice] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const setupReadyRef = useRef<boolean>(false);
  const frameIntervalRef = useRef<number | null>(null);

  // Mic capture refs
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);

  // Tutor audio playback refs
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  // Latest prop/state refs for async callbacks
  const speakerMutedRef = useRef<boolean>(speakerMuted);
  const problemRef = useRef(problem);
  const sessionIdRef = useRef(sessionId);
  const captureRef = useRef(captureSnapshotB64);
  const emitEventRef = useRef(onEmitEvent);
  const toolCallRef = useRef(onLiveToolCall);
  const transcriptRef = useRef<string>("");

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
  }, [speakerMuted]);

  useEffect(() => {
    problemRef.current = problem;
  }, [problem]);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    captureRef.current = captureSnapshotB64;
  }, [captureSnapshotB64]);

  useEffect(() => {
    emitEventRef.current = onEmitEvent;
  }, [onEmitEvent]);

  useEffect(() => {
    toolCallRef.current = onLiveToolCall;
  }, [onLiveToolCall]);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped source
      }
    }
    activeSourcesRef.current.clear();
    nextPlayTimeRef.current = 0;
    setIsTutorSpeaking(false);
  }, []);

  const enqueuePcmAudio = useCallback((b64Pcm: string) => {
    if (speakerMutedRef.current) return;
    try {
      let ctx = outputAudioCtxRef.current;
      if (!ctx || ctx.state === "closed") {
        ctx = new AudioContext({ sampleRate: OUTPUT_PCM_SAMPLE_RATE });
        outputAudioCtxRef.current = ctx;
      }
      if (ctx.state === "suspended") {
        void ctx.resume();
      }

      const int16 = base64ToInt16Array(b64Pcm);
      if (int16.length === 0) return;

      const audioBuf = ctx.createBuffer(1, int16.length, OUTPUT_PCM_SAMPLE_RATE);
      const channel = audioBuf.getChannelData(0);
      for (let i = 0; i < int16.length; i += 1) {
        channel[i] = int16[i] / 32768;
      }

      const source = ctx.createBufferSource();
      source.buffer = audioBuf;
      source.connect(ctx.destination);

      const startAt = Math.max(ctx.currentTime + 0.02, nextPlayTimeRef.current);
      nextPlayTimeRef.current = startAt + audioBuf.duration;

      activeSourcesRef.current.add(source);
      setIsTutorSpeaking(true);
      source.onended = () => {
        activeSourcesRef.current.delete(source);
        if (activeSourcesRef.current.size === 0) {
          setIsTutorSpeaking(false);
        }
      };
      source.start(startAt);
    } catch {
      // Non-fatal audio playback error
    }
  }, []);

  const sendJson = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const teardownMic = useCallback(() => {
    if (workletNodeRef.current) {
      workletNodeRef.current.port.onmessage = null;
      workletNodeRef.current.disconnect();
      workletNodeRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      void inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
  }, []);

  const attachMicrophone = useCallback(async (): Promise<boolean> => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicMode("denied");
      setLiveNotice(
        "Microphone API is unavailable in this browser context — continuing in Vision-Only + Heuristic mode."
      );
      return false;
    }

    setMicMode("requesting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const audioCtx = new AudioContext();
      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
      }
      await audioCtx.audioWorklet.addModule("/audio-processor.worklet.js");

      const source = audioCtx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(audioCtx, "pcm-downsampler-processor");

      worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (!setupReadyRef.current) return;
        const b64Pcm = arrayBufferToBase64(event.data);
        sendJson({
          realtimeInput: {
            mediaChunks: [
              {
                mimeType: "audio/pcm;rate=16000",
                data: b64Pcm,
              },
            ],
          },
        });
      };

      source.connect(worklet);

      mediaStreamRef.current = stream;
      inputAudioCtxRef.current = audioCtx;
      workletNodeRef.current = worklet;
      setMicMode("active");
      setUseMicOnStart(true);
      return true;
    } catch {
      teardownMic();
      setMicMode("denied");
      setUseMicOnStart(false);
      setLiveNotice(
        "Microphone access not granted — continuing in Live Vision-Only + Heuristic mode without audio."
      );
      return false;
    }
  }, [sendJson, teardownMic]);

  const stopSession = useCallback(() => {
    if (frameIntervalRef.current !== null) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    setupReadyRef.current = false;
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close error
      }
      wsRef.current = null;
    }
    teardownMic();
    stopPlaybackQueue();
    setStatus("disconnected");
    setMicMode("off");
  }, [stopPlaybackQueue, teardownMic]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      stopSession();
      if (outputAudioCtxRef.current) {
        void outputAudioCtxRef.current.close().catch(() => {});
        outputAudioCtxRef.current = null;
      }
    };
  }, [stopSession]);

  const pushImmediateSnapshot = useCallback(
    (b64: string) => {
      if (!b64 || !setupReadyRef.current) return;
      sendJson({
        realtimeInput: {
          mediaChunks: [
            {
              mimeType: "image/jpeg",
              data: b64,
            },
          ],
        },
      });
    },
    [sendJson]
  );

  const handleServerMessage = useCallback(
    async (rawText: string) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        return;
      }

      if ("setupComplete" in msg) {
        setupReadyRef.current = true;
        setStatus("observing");

        // Push initial workspace frame right away
        const firstSnap = captureRef.current();
        if (firstSnap) {
          pushImmediateSnapshot(firstSnap);
        }

        // Start 2.5s periodic visual frame loop
        if (frameIntervalRef.current !== null) {
          window.clearInterval(frameIntervalRef.current);
        }
        frameIntervalRef.current = window.setInterval(() => {
          if (!setupReadyRef.current) return;
          const snap = captureRef.current();
          if (snap) {
            pushImmediateSnapshot(snap);
          }
        }, FRAME_INTERVAL_MS);
        return;
      }

      // Handle serverContent (audio playback, interruptions, transcripts)
      const serverContent = msg.serverContent as Record<string, unknown> | undefined;
      if (serverContent) {
        if (serverContent.interrupted) {
          stopPlaybackQueue();
        }

        const inputTx = serverContent.inputTranscription as { text?: string } | undefined;
        if (inputTx?.text && inputTx.text.trim()) {
          const piece = inputTx.text.trim();
          const combined = `${transcriptRef.current} ${piece}`.trim().slice(-500);
          transcriptRef.current = combined;
          setTranscriptExcerpt(combined);
          emitEventRef.current("transcript_chunk", {
            speaker: "student",
            text: piece,
            is_final: true,
          });
        }

        const outputTx = serverContent.outputTranscription as { text?: string } | undefined;
        if (outputTx?.text && outputTx.text.trim()) {
          const piece = outputTx.text.trim();
          setTutorCaption((prev) => {
            const next = prev ? `${prev} ${piece}` : piece;
            return next.slice(-280);
          });
        }

        const modelTurn = serverContent.modelTurn as
          | { parts?: Array<{ text?: string; inlineData?: { mimeType?: string; data?: string } }> }
          | undefined;
        if (modelTurn?.parts) {
          for (const part of modelTurn.parts) {
            if (part.inlineData?.data && part.inlineData.mimeType?.startsWith("audio/pcm")) {
              enqueuePcmAudio(part.inlineData.data);
            }
            if (part.text && part.text.trim()) {
              setTutorCaption(part.text.trim());
            }
          }
        }
      }

      // Handle toolCall (trigger_misconception_sim)
      const toolCall = msg.toolCall as
        | { functionCalls?: Array<{ id: string; name: string; args?: Record<string, unknown> }> }
        | undefined;
      if (toolCall?.functionCalls && toolCall.functionCalls.length > 0) {
        for (const call of toolCall.functionCalls) {
          if (call.name !== "trigger_misconception_sim") continue;
          setTutorCaption(null);
          const result = await toolCallRef.current(call.args ?? {}, transcriptRef.current);
          sendJson({
            toolResponse: {
              functionResponses: [
                {
                  id: call.id,
                  name: call.name,
                  response: result,
                },
              ],
            },
          });
        }
      }
    },
    [enqueuePcmAudio, pushImmediateSnapshot, sendJson, stopPlaybackQueue]
  );

  const startSession = useCallback(
    async (overrideWithMic?: boolean) => {
      if (status === "connecting" || status === "observing") return;
      const wantMic = overrideWithMic ?? useMicOnStart;
      setLiveNotice(null);
      setTutorCaption(null);
      setStatus("connecting");

      try {
        const tokenResp = await mintSessionToken({
          problem_id: problemRef.current.id,
          session_id: sessionIdRef.current,
        });

        // Only request microphone if the user explicitly enabled mic access
        if (wantMic) {
          await attachMicrophone();
        } else {
          setMicMode("off");
          setLiveNotice(
            "Live Vision-Only session active (microphone disabled). Enable Mic anytime if you want voice coaching."
          );
        }

        const wsUrl = `${tokenResp.ws_url}?access_token=${encodeURIComponent(tokenResp.ephemeral_token)}`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          const setupPayload = buildLiveSetupPayload(tokenResp.live_model, problemRef.current);
          ws.send(JSON.stringify(setupPayload));
        };

        ws.onmessage = (event: MessageEvent) => {
          if (typeof event.data === "string") {
            void handleServerMessage(event.data);
          } else if (event.data instanceof Blob) {
            void event.data.text().then((text) => void handleServerMessage(text));
          }
        };

        ws.onerror = () => {
          setLiveNotice(
            "Gemini Live connection encountered an error — local heuristic friction detector remains active."
          );
        };

        ws.onclose = () => {
          if (frameIntervalRef.current !== null) {
            window.clearInterval(frameIntervalRef.current);
            frameIntervalRef.current = null;
          }
          setupReadyRef.current = false;
          wsRef.current = null;
          teardownMic();
          stopPlaybackQueue();
          setStatus("disconnected");
          setMicMode("off");
        };
      } catch (err) {
        teardownMic();
        setStatus("disconnected");
        setMicMode("off");
        const detail = err instanceof Error ? err.message : "Could not mint Live session token.";
        setLiveNotice(
          `Live Session unavailable (${detail}) — running seamlessly in silent heuristic mode.`
        );
      }
    },
    [attachMicrophone, handleServerMessage, status, stopPlaybackQueue, teardownMic, useMicOnStart]
  );

  const toggleMic = useCallback(async () => {
    // Before starting Live session: toggle user's explicit opt-in / opt-out preference
    if (status === "disconnected" || status === "error") {
      setUseMicOnStart((prev) => {
        const next = !prev;
        setLiveNotice(
          next
            ? "Mic enabled for next Live Session (browser will ask for mic permission when you start)."
            : "Mic disabled — Live Session will run in Vision-Only mode without requesting mic access."
        );
        return next;
      });
      return;
    }

    // During active Live session:
    if (micMode === "active") {
      // Mute both hardware track and AudioWorklet
      if (mediaStreamRef.current) {
        for (const t of mediaStreamRef.current.getAudioTracks()) {
          t.enabled = false;
        }
      }
      workletNodeRef.current?.port.postMessage({ type: "setMuted", muted: true });
      setMicMode("muted");
      return;
    }

    if (micMode === "muted" && mediaStreamRef.current) {
      for (const t of mediaStreamRef.current.getAudioTracks()) {
        t.enabled = true;
      }
      workletNodeRef.current?.port.postMessage({ type: "setMuted", muted: false });
      setMicMode("active");
      return;
    }

    // If user started Vision-Only (micMode === "off" or "denied"), let them opt in mid-session!
    await attachMicrophone();
  }, [attachMicrophone, micMode, status]);

  const toggleSpeakerMute = useCallback(() => {
    setSpeakerMuted((prev) => {
      const next = !prev;
      if (next) {
        stopPlaybackQueue();
      }
      return next;
    });
  }, [stopPlaybackQueue]);

  const dismissNotice = useCallback(() => setLiveNotice(null), []);

  const clearTranscripts = useCallback(() => {
    transcriptRef.current = "";
    setTranscriptExcerpt("");
    setTutorCaption(null);
  }, []);

  return {
    status,
    micMode,
    useMicOnStart,
    speakerMuted,
    isTutorSpeaking,
    tutorCaption,
    transcriptExcerpt,
    liveNotice,
    startSession,
    stopSession,
    toggleMic,
    toggleSpeakerMute,
    dismissNotice,
    pushImmediateSnapshot,
    clearTranscripts,
  };
}
