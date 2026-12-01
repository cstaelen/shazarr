import { ReactNode, useEffect, useRef, useState } from "react";
import { Haptics } from "@capacitor/haptics";
import { VoiceRecorder } from "capacitor-voice-recorder";
import { Shazam } from "shazam-api";

import { RECORD_DURATION, SEARCH_TIMEOUT } from "../../constant";
import errorCodes, { ErrorCodeType } from "../Config/errorCode";
import { useConfigProvider } from "../Config/useConfig";
import { HistoryItem } from "../History/context";
import { useHistoryProvider } from "../History/useHistory";

import { RecordingStatusType, ShazarrContext } from "./context";
import { transcodePCM16 } from "./utils";

export type { RecordingStatusType } from "./context";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const withTimeout = <T,>(promise: Promise<T>) =>
  Promise.race([
    promise,
    wait(SEARCH_TIMEOUT).then(() => Promise.reject(new Error("SHAZAM_API_ERROR"))),
  ]) as Promise<T>;

const toErrorCode = (error: unknown): ErrorCodeType => {
  const message = error instanceof Error ? error.message : "";
  return message in errorCodes ? (message as ErrorCodeType) : "ERROR_RECORDING";
};

export function ShazarrProvider({ children }: { children: ReactNode }) {
  const [audio, setAudio] = useState<string>();
  const [showInlineResult, setShowInlineResult] = useState(false);
  const [openResultDate, setOpenResultDate] = useState<number>();
  const [shazarrLoading, setShazarrLoading] = useState(false);
  const [recordingError, setRecordingError] = useState<ErrorCodeType | undefined>();
  const [recordingStatus, setRecordingStatus] = useState<RecordingStatusType>("inactive");

  const { config, isNetworkConnected } = useConfigProvider();

  const {
    actions: { addItemToHistory },
  } = useHistoryProvider();

  /** One search at a time: starting or cancelling one bumps the id */
  const searchId = useRef(0);

  const vibrateAction = async () => {
    try {
      await Haptics.vibrate();
    } catch (err) {
      console.error(err);
    }
  };

  /** Hands the microphone back, whatever state the recorder is in. */
  const releaseRecorder = async () => {
    try {
      const { status } = await VoiceRecorder.getCurrentStatus();
      if (status !== "NONE") await VoiceRecorder.stopRecording();
    } catch (err) {
      console.error("shazarr:", err);
    }
  };

  const dismissInlineResult = () => {
    setShowInlineResult(false);
  };

  const resetSearch = async () => {
    searchId.current += 1;

    setShowInlineResult(false);
    setAudio(undefined);
    setRecordingStatus("inactive");
    setShazarrLoading(false);
    setRecordingError(undefined);

    await releaseRecorder();
  };

  const runSearch = async (getRecord: () => Promise<string | undefined>) => {
    await resetSearch();
    const id = searchId.current;
    const isCurrent = () => searchId.current === id;

    try {
      const record = await getRecord();

      if (!isCurrent()) return;
      if (!record) throw new Error("EMPTY_RECORDING");

      setAudio(record);
      await vibrateAction();

      if (!isNetworkConnected) {
        addItemToHistory({
          title: "Offline record",
          artist: "Not discovered",
          date: Date.now(),
          stream: record,
        });
        return;
      }

      setRecordingStatus("searching");
      setShazarrLoading(true);

      const samples = await transcodePCM16(record);
      const result = await withTimeout(new Shazam().fullRecognizeSong(samples)).catch((err) => {
        console.error("shazarr:", err);
        throw new Error("SHAZAM_API_ERROR");
      });

      if (!isCurrent()) return;

      console.log("shazarr:", result);
      const track = result?.track;

      if (!track?.title) throw new Error("SHAZARR_NOT_FOUND");

      addItemToHistory({
        title: track.title,
        artist: track.subtitle,
        date: Date.now(),
        data: track,
      });
      setShowInlineResult(true);
    } catch (err) {
      console.error("shazarr:", err);
      if (isCurrent()) setRecordingError(toErrorCode(err));
    } finally {
      if (isCurrent()) {
        setRecordingStatus("inactive");
        setShazarrLoading(false);
        await vibrateAction();
        await releaseRecorder();
      }
    }
  };

  const startRecording = (duration: number = RECORD_DURATION) =>
    runSearch(async () => {
      const { value: hasPerm } = await VoiceRecorder.hasAudioRecordingPermission();

      if (!hasPerm) {
        const { value: granted } = await VoiceRecorder.requestAudioRecordingPermission();
        if (!granted) throw new Error("MISSING_PERMISSION");
      }

      await vibrateAction();
      setRecordingStatus("recording");

      await VoiceRecorder.startRecording();
      await wait(duration);

      const { value } = await VoiceRecorder.stopRecording();
      return value.recordDataBase64;
    });

  const searchOfflineRecord = (item: HistoryItem) => {
    if (!item?.stream) return;
    const { stream } = item;

    return runSearch(async () => stream);
  };

  const hasCheckedLaunchConfig = useRef(false);

  useEffect(() => {
    if (hasCheckedLaunchConfig.current) return;
    if (!config) return;
    hasCheckedLaunchConfig.current = true;

    if (!config.auto_listen_on_launch) return;
    if (recordingStatus !== "inactive") return;

    setTimeout(() => startRecording(), 0);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  const value = {
    recordingError,
    shazarrLoading,
    showInlineResult,
    openResultDate,
    recordingStatus,
    audio,
    actions: {
      startRecording,
      resetSearch,
      dismissInlineResult,
      searchOfflineRecord,
      setOpenResultDate,
    },
  };

  return <ShazarrContext.Provider value={value}>{children}</ShazarrContext.Provider>;
}
