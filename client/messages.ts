import { defineTranslations } from "@getpaseo/plugin/client";
import { en } from "./locales/en";
import { ko } from "./locales/ko";
import { zhCN } from "./locales/zh-CN";

export const RESOURCES = { en, ko, "zh-CN": zhCN } as const;

export type Language = keyof typeof RESOURCES;

/** For host-rendered labels (view and settings titles), which follow the app language. */
export const messages = defineTranslations({ resources: RESOURCES });
