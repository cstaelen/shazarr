import type { VoiceRecorderPlugin } from "capacitor-voice-recorder";

import { mockRecordBase64 } from "./recordBase64";

/** Stands in for the recorder in the E2E suite: the test browser has no
 *  microphone, and Capacitor lazy loads its web implementation over HTTP. */
let status: "RECORDING" | "NONE" = "NONE";

export const VoiceRecorder = {
  canDeviceVoiceRecord: async () => ({ value: true }),
  hasAudioRecordingPermission: async () => ({ value: true }),
  requestAudioRecordingPermission: async () => ({ value: true }),

  getCurrentStatus: async () => ({ status }),

  startRecording: async () => {
    status = "RECORDING";
    return { value: true };
  },

  stopRecording: async () => {
    status = "NONE";
    return {
      value: {
        recordDataBase64: mockRecordBase64,
        msDuration: 6000,
        mimeType: "audio/aac",
      },
    };
  },
} satisfies Partial<VoiceRecorderPlugin>;
