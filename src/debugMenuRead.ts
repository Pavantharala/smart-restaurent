import { collection, getDocs } from "firebase/firestore";
import { db } from "./firebase";

export async function testMenuRead() {
  try {
    const snapshot = await getDocs(collection(db, "menu"));

    console.log("[Diagnostic] MENU READ SUCCESS:", {
      count: snapshot.size,
      documents: snapshot.docs.map((item) => ({
        id: item.id,
        name: item.data().name,
      })),
    });
  } catch (error: any) {
    console.error("[Diagnostic] MENU READ FAILED:", {
      code: error.code,
      message: error.message,
    });
  }
}
