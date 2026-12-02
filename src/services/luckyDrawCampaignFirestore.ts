
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import type { LuckyDrawConfig } from "../types/LuckyDraw";

const CAMPAIGNS_COLLECTION = "luckyDrawCampaigns";
const CAMPAIGN_DOCUMENT = "active";

export interface FirestoreLuckyDrawCampaign {
  config: LuckyDrawConfig;
  updatedBy: string;
  updatedAt: unknown;
}

// Subscribe to the shared campaign configuration.
export function subscribeToLuckyDrawCampaign(
  onCampaign: (config: LuckyDrawConfig) => void,
  onMissing: () => void,
  onError: (error: Error) => void,
  firestore: Firestore = db,
): Unsubscribe {
  const campaignRef = doc(
    firestore,
    CAMPAIGNS_COLLECTION,
    CAMPAIGN_DOCUMENT,
  );

  return onSnapshot(
    campaignRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onMissing();
        return;
      }

      const data = snapshot.data();

      if (
        !data.config ||
        typeof data.config !== "object"
      ) {
        onError(
          new Error("Lucky Draw campaign configuration is invalid."),
        );
        return;
      }

      onCampaign(data.config as LuckyDrawConfig);
    },
    (error) => onError(error),
  );
}

// Save campaign configuration using the verified Admin account.
// Firestore rules must independently verify the Admin role.
export async function saveLuckyDrawCampaign(
  config: LuckyDrawConfig,
  adminUid: string,
): Promise<void> {
  if (
    !auth.currentUser ||
    auth.currentUser.uid !== adminUid
  ) {
    throw new Error("A verified Admin account is required.");
  }

  const campaignRef = doc(
    db,
    CAMPAIGNS_COLLECTION,
    CAMPAIGN_DOCUMENT,
  );

  await setDoc(campaignRef, {
    config,
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  });
}
