/**
 * The PDF view, stubbed for the visual build because it has no browser
 * implementation. The screenshots do not claim to cover it — a real PDF page
 * renders in the native viewer, not here.
 */
import { View, type StyleProp, type ViewStyle } from "react-native";

/**
 * An empty sheet, and empty on purpose: any text here would render in whatever
 * font the machine falls back to, and the baselines would then differ between a
 * laptop and the container.
 */
export function PdfPlaceholder({ style }: { style?: StyleProp<ViewStyle> }) {
  return (
    <View
      style={
        style ?? {
          width: 300,
          height: 380,
          backgroundColor: "#ffffff",
          borderWidth: 1,
          borderColor: "#e3e6e3",
          borderRadius: 4,
        }
      }
    />
  );
}

export default PdfPlaceholder;
