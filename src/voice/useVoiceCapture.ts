import { useCallback, useEffect, useRef, useState } from 'react';
import type { StagedAudioClip } from '../sync/syncDump';
import { createVoiceController, type VoiceSnapshot } from './voiceController';

const INITIAL_SNAPSHOT: VoiceSnapshot = {
  mode: 'idle',
  interimText: '',
  elapsedMs: 0,
  remainingWarningSeconds: null,
  fallbackNotice: null,
  error: null,
};

export function useVoiceCapture(deps: {
  text: string;
  onTextChange: (next: string) => void;
  onAudioClipReady: (clip: StagedAudioClip) => void;
}): VoiceSnapshot & { toggle: () => void; stop: () => void } {
  const [snapshot, setSnapshot] = useState<VoiceSnapshot>(INITIAL_SNAPSHOT);
  const textRef = useRef(deps.text);
  const onTextChangeRef = useRef(deps.onTextChange);
  const onClipRef = useRef(deps.onAudioClipReady);

  textRef.current = deps.text;
  onTextChangeRef.current = deps.onTextChange;
  onClipRef.current = deps.onAudioClipReady;

  const controllerRef = useRef<ReturnType<typeof createVoiceController> | null>(null);

  useEffect(() => {
    const controller = createVoiceController({
      getText: () => textRef.current,
      setText: (next) => onTextChangeRef.current(next),
      onAudioClipReady: (clip) => onClipRef.current(clip),
      onStateChange: (next) => setSnapshot(next),
    });
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  const toggle = useCallback(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    if (ctrl.getSnapshot().mode === 'idle') {
      void ctrl.start();
    } else {
      ctrl.stop();
    }
  }, []);

  const stop = useCallback(() => {
    controllerRef.current?.stop();
  }, []);

  return { ...snapshot, toggle, stop };
}
