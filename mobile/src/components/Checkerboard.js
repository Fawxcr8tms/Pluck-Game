import { StyleSheet, View } from 'react-native';

/** The "this bit is see-through" pattern behind cut-outs. */
export default function Checkerboard() {
  const cells = [];
  for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++) {
    cells.push(<View key={`${r}-${c}`} style={{ width: `${100 / 12}%`, height: `${100 / 12}%`, backgroundColor: (r + c) % 2 ? '#E9E4EE' : '#FFFFFF' }} />);
  }
  return <View style={[StyleSheet.absoluteFill, { flexDirection: 'row', flexWrap: 'wrap' }]}>{cells}</View>;
}
