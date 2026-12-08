export const PLATFORM_TAGS = ['iOS', 'iOS 26+', 'Android', 'Android 13+', 'Web'] as const;

export type PlatformTag = (typeof PLATFORM_TAGS)[number];

export interface PropRow {
  name: string;
  type: string;
  default: string;
  /** Only on props that do not work on every platform. */
  platform?: PlatformTag[];
  description: string;
}

export interface EnumRow {
  value: string;
  description: string;
}

export interface CompatRow {
  feature: string;
  ios: string;
  android: string;
  web: string;
}
