import * as Print from "expo-print";
import { Platform } from "react-native";

/**
 * The system print dialog for a printable page (lib/printouts.ts): any printer, or "Save as PDF". On the web
 * expo-print would print the whole app screen, so the page opens in its own window and prints from there.
 * Closing the dialog without printing is not an error; a blocked window or a print already open has its own code.
 */
export async function printHtml(html: string): Promise<void> {
  if (Platform.OS === "web") {
    const win = window.open("", "_blank");
    if (!win) throw new Error("print_blocked");
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
    return;
  }
  try {
    await Print.printAsync({ html });
  } catch (error) {
    const message = (error as Error).message;
    if (/already in progress/i.test(message)) throw new Error("print_busy");
    if (!/did not complete|cancel/i.test(message)) throw error;
  }
}
