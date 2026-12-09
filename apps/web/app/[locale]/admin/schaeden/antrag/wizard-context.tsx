"use client";

import type { insurance } from "@mon/core";
import { createContext, useContext } from "react";

import type { Locale } from "@/lib/i18n/config";

import type { Draft, FileRef, ListKey } from "./antrag-types";

export interface WizardApi {
  locale: Locale;
  readOnly: boolean;
  showErrors: boolean;
  draft: Draft;
  state: insurance.ApplicationState;
  files: FileRef[];
  issues: ReadonlyMap<string, readonly insurance.InsuranceIssue[]>;
  appId: string | null;
  setAnswer: (key: string, value: insurance.FieldValue) => void;
  setRowValue: (list: ListKey, rowId: string, key: string, value: insurance.FieldValue) => void;
  setRows: (list: ListKey, rows: insurance.ListRow[]) => void;
  ensureSaved: () => Promise<string>;
  addFile: (file: FileRef) => void;
  removeFile: (id: string) => void;
  goTo: (section: insurance.InsuranceSectionId) => void;
}

export const WizardContext = createContext<WizardApi | null>(null);

export function useWizard(): WizardApi {
  const value = useContext(WizardContext);
  if (!value) throw new Error("useWizard outside the application wizard");
  return value;
}
