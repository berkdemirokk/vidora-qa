/** Capability and job contracts for optional generation adapters. */
type Media = { uri: string; width: number; height: number };
type Video = Media & { fps: number; durationSeconds: number };
type CanvasSize = Pick<Media, "width" | "height">;
type VideoSize = CanvasSize & Pick<Video, "fps" | "durationSeconds">;

type Operations = {
  imageToVideo: { input: { image: Media; prompt: string; output: VideoSize }; output: Video };
  textToVideo: { input: { prompt: string; output: VideoSize }; output: Video };
  imageEditing: { input: { image: Media; prompt: string }; output: Media };
  backgroundGeneration: { input: { prompt: string; output: CanvasSize }; output: Media };
  inpainting: { input: { image: Media; mask: Media; prompt: string }; output: Media };
  segmentation: { input: { image: Media }; output: Media };
  depthEstimation: { input: { image: Media }; output: Media };
  upscaling: { input: { image: Media; output: CanvasSize }; output: Media };
  frameInterpolation: { input: { video: Video; targetFps: number }; output: Video };
};

export type GenerationCapability = keyof Operations;
type Tier = "ai-scene-motion" | "generative-video";
type UnavailableReason = "not-configured" | "offline" | "unsupported" | "quota" | "budget";

export type GenerationAvailability =
  | { ready: true; capabilities: readonly GenerationCapability[] }
  | { ready: false; reason: UnavailableReason };

type JobRef<K extends GenerationCapability> = {
  providerId: string;
  id: string;
  capability: K;
};

export type GenerationJob<K extends GenerationCapability> =
  | { state: "queued" | "running" | "cancelled" }
  | { state: "failed"; code: string; retryable: boolean }
  | { state: "succeeded"; output: Operations[K]["output"] };

export type GenerationUsage = {
  used: number;
  limit: number | null;
  unit: string;
  resetsAt: string | null;
};

export interface GenerationProvider {
  readonly id: string;
  readonly tier: Tier;
  availability(): Promise<GenerationAvailability>;
  /** Reusing a key for the same submission returns its original job. */
  submit<K extends GenerationCapability>(
    capability: K,
    input: Operations[K]["input"],
    idempotencyKey: string,
  ): Promise<JobRef<K>>;
  status<K extends GenerationCapability>(job: JobRef<K>): Promise<GenerationJob<K>>;
  /** Returns the authoritative current state, including races with completion. */
  cancel<K extends GenerationCapability>(job: JobRef<K>): Promise<GenerationJob<K>>;
  /** Returns a new job for a retryable failure, idempotent for the retry key. */
  retry<K extends GenerationCapability>(job: JobRef<K>, idempotencyKey: string): Promise<JobRef<K>>;
  usage(): Promise<GenerationUsage>;
}

/** Probe declared operations before offering them. A failed probe stays unavailable. */
export async function availableGenerationCapabilities(
  provider: GenerationProvider | undefined,
): Promise<readonly GenerationCapability[]> {
  if (!provider) return [];
  try {
    const availability = await provider.availability();
    return availability.ready ? availability.capabilities : [];
  } catch {
    return [];
  }
}
