import { useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { useTheme } from '../../../lib/theme';
import { T } from '../../ui';
import { linePoints, niceMax, shortDate, tickIndexes } from './scale';

/** Série diária (ativos, cadastros, planos). Redimensiona com o contêiner; toque mostra o valor do dia. */
export function LineChart({
  data,
  height = 180,
  label,
  color,
}: {
  data: { date: string; value: number }[];
  height?: number;
  label: string;
  color?: string;
}) {
  const theme = useTheme();
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const pad = { l: 30, r: 8, t: 10, b: 22 };
  const iw = Math.max(0, w - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const pts = linePoints(
    data.map((d) => d.value),
    iw,
    ih,
    max,
  );
  const compact = w < 420;
  const ticks = tickIndexes(data.length, compact ? 4 : 7);
  const c = color ?? theme.colors.primary;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${(p.x + pad.l).toFixed(1)},${(p.y + pad.t).toFixed(1)}`).join(' ');
  const s = sel != null ? data[sel] : null;
  const total = data.reduce((a, x) => a + x.value, 0);

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={`${label}: total ${total} no período`}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
        <T v="label">{label}</T>
        <T v="caption">{s ? `${shortDate(s.date, false)}: ${s.value}` : `Total ${total}`}</T>
      </View>
      {w > 0 && (
        <View>
          <Svg width={w} height={height}>
            {[0, 0.5, 1].map((f) => (
              <Line
                key={f}
                x1={pad.l}
                x2={w - pad.r}
                y1={pad.t + ih * (1 - f)}
                y2={pad.t + ih * (1 - f)}
                stroke={theme.colors.border}
                strokeWidth={1}
              />
            ))}
            {[0, 0.5, 1].map((f) => (
              <SvgText
                key={`y${f}`}
                x={pad.l - 4}
                y={pad.t + ih * (1 - f) + 4}
                fontSize={10}
                fill={theme.colors.textFaint}
                textAnchor="end"
              >
                {String(Math.round(max * f))}
              </SvgText>
            ))}
            {d ? <Path d={d} stroke={c} strokeWidth={2.5} fill="none" /> : null}
            {sel != null && pts[sel] && <Circle cx={pts[sel]!.x + pad.l} cy={pts[sel]!.y + pad.t} r={5} fill={c} />}
            {ticks.map((i) => (
              <SvgText
                key={`x${i}`}
                x={(pts[i]?.x ?? 0) + pad.l}
                y={height - 6}
                fontSize={10}
                fill={theme.colors.textFaint}
                textAnchor="middle"
              >
                {data[i] ? shortDate(data[i]!.date, compact) : ''}
              </SvgText>
            ))}
          </Svg>
          {/* Faixas tocáveis: uma por dia */}
          <View style={{ position: 'absolute', left: pad.l, right: pad.r, top: 0, bottom: 0, flexDirection: 'row' }}>
            {data.map((x, i) => (
              <Pressable
                key={x.date}
                accessibilityLabel={`${shortDate(x.date, false)}: ${x.value}`}
                onPress={() => setSel(sel === i ? null : i)}
                style={{ flex: 1 }}
              />
            ))}
          </View>
        </View>
      )}
    </View>
  );
}
