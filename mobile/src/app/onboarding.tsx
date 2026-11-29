import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { FlatList, Pressable, useWindowDimensions, View, type ViewToken } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Button, T } from '../components/ui';
import { useApp } from '../lib/app-state';
import { onboarding } from '../lib/onboarding';
import { useTheme } from '../lib/theme';

type Art = (c: { p: string; a: string; s: string }) => React.ReactElement;

const SLIDES: { title: string; text: string; art: Art }[] = [
  {
    title: 'Encontre sua linha',
    text: 'Busque por número, nome ou bairro, veja horários e favorite as linhas que você mais usa.',
    art: ({ p, a, s }) => (
      <Svg width={200} height={160} viewBox="0 0 200 160">
        <Rect x={30} y={40} width={140} height={70} rx={16} fill={p} />
        <Rect x={44} y={54} width={50} height={26} rx={6} fill={s} />
        <Rect x={106} y={54} width={50} height={26} rx={6} fill={s} />
        <Circle cx={62} cy={116} r={12} fill={a} />
        <Circle cx={138} cy={116} r={12} fill={a} />
      </Svg>
    ),
  },
  {
    title: 'Ônibus ao vivo',
    text: 'Acompanhe no mapa onde o ônibus está e receba aviso quando ele estiver chegando ao seu ponto.',
    art: ({ p, a, s }) => (
      <Svg width={200} height={160} viewBox="0 0 200 160">
        <Rect x={20} y={20} width={160} height={120} rx={16} fill={s} />
        <Path d="M40 120 C 80 40, 120 140, 160 50" stroke={p} strokeWidth={8} fill="none" strokeLinecap="round" />
        <Circle cx={100} cy={90} r={14} fill={a} />
        <Circle cx={160} cy={50} r={9} fill={p} />
      </Svg>
    ),
  },
  {
    title: 'Planeje a viagem',
    text: 'Escolha origem e destino e compare opções com tempo, caminhada, baldeações e custo da passagem.',
    art: ({ p, a, s }) => (
      <Svg width={200} height={160} viewBox="0 0 200 160">
        <Circle cx={50} cy={40} r={14} fill={a} />
        <Path d="M50 54 V 100 H 150 V 120" stroke={p} strokeWidth={6} fill="none" strokeDasharray="10 8" />
        <Path d="M150 140 c 0 0 22 -22 22 -38 a 22 22 0 1 0 -44 0 c 0 16 22 38 22 38z" fill={p} />
        <Rect x={70} y={70} width={60} height={14} rx={7} fill={s} />
      </Svg>
    ),
  },
  {
    title: 'Câmera e voz',
    text: 'Leia o QR Code do ponto, fotografe problemas e busque linhas falando. Funciona offline também.',
    art: ({ p, a, s }) => (
      <Svg width={200} height={160} viewBox="0 0 200 160">
        <Rect x={30} y={40} width={90} height={80} rx={12} fill={p} />
        <Circle cx={75} cy={80} r={22} fill={s} />
        <Circle cx={75} cy={80} r={10} fill={p} />
        <Rect x={140} y={50} width={30} height={50} rx={15} fill={a} />
        <Path d="M130 90 a 25 25 0 0 0 50 0 M155 115 v 15" stroke={a} strokeWidth={6} fill="none" />
      </Svg>
    ),
  },
  {
    title: 'Ganhe pontos ajudando',
    text: 'Avalie linhas, envie fotos e sugestões. Cada contribuição vale pontos e sobe seu nível.',
    art: ({ p, a, s }) => (
      <Svg width={200} height={160} viewBox="0 0 200 160">
        <Rect x={60} y={110} width={80} height={20} rx={6} fill={p} />
        <Path d="M70 30 h60 v30 a30 30 0 0 1 -60 0z" fill={a} />
        <Rect x={92} y={88} width={16} height={22} fill={a} />
        <Circle cx={100} cy={52} r={10} fill={s} />
      </Svg>
    ),
  },
];

/** US56 — tutorial de 5 telas na primeira abertura; pode ser pulado e revisto em Perfil → Ver tutorial. */
export default function Onboarding() {
  const theme = useTheme();
  const { user } = useApp();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList>(null);
  const [index, setIndex] = useState(0);
  const last = index === SLIDES.length - 1;
  const colors = { p: theme.colors.primary, a: theme.colors.amber, s: theme.colors.tint };

  const finish = async () => {
    await onboarding.markSeen(!!user);
    router.replace(user ? '/home' : '/login');
  };
  const next = () => (last ? void finish() : list.current?.scrollToIndex({ index: index + 1, animated: true }));
  // A FlatList exige a mesma função durante toda a vida da lista
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const i = viewableItems[0]?.index;
    if (typeof i === 'number') setIndex(i);
  });

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', padding: 16 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Pular tutorial" hitSlop={12} onPress={() => void finish()}>
          <T v="h3" color={theme.colors.primary}>
            Pular
          </T>
        </Pressable>
      </View>
      <FlatList
        ref={list}
        data={SLIDES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(s) => s.title}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item, index: i }) => (
          <View
            style={{ width, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 18 }}
            accessible
            accessibilityLabel={`Passo ${i + 1} de ${SLIDES.length}. ${item.title}. ${item.text}`}
          >
            {item.art(colors)}
            <T v="h1" center>
              {item.title}
            </T>
            <T v="body" center style={{ maxWidth: 420 }}>
              {item.text}
            </T>
          </View>
        )}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 20 }}>
        {SLIDES.map((s, i) => (
          <View
            key={s.title}
            style={{
              width: i === index ? 22 : 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: i === index ? theme.colors.primary : theme.colors.border,
            }}
          />
        ))}
      </View>
      <View style={{ paddingHorizontal: 24, width: '100%', maxWidth: 480, alignSelf: 'center' }}>
        <Button title={last ? 'Começar' : 'Próximo'} onPress={next} />
      </View>
    </View>
  );
}
