import React, { useState } from 'react';
import {
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import LegacyAssessmentScreen from './LegacyAssessmentScreen';
import PosturalAssessmentScreen from './PosturalAssessmentScreen';

export default function HomeScreen() {
  const [protocol, setProtocol] = useState(null);

  if (protocol === 'legacy') {
    return <LegacyAssessmentScreen onExit={() => setProtocol(null)} />;
  }
  if (protocol === 'postural') {
    return <PosturalAssessmentScreen onExit={() => setProtocol(null)} />;
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#F4F7F5" />
      <View style={styles.container}>
        <Text style={styles.title}>Monitoramento postural</Text>
        <Text style={styles.subtitle}>Selecione o protocolo de coleta</Text>
        <TouchableOpacity
          style={styles.protocolCard}
          onPress={() => setProtocol('postural')}
          accessibilityRole="button"
        >
          <Text style={styles.protocolTitle}>Equilíbrio estático</Text>
          <Text style={styles.protocolDescription}>
            Acelerômetro e giroscópio, condições posturais e métricas por eixo
            anatômico.
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.protocolCard, styles.legacyCard]}
          onPress={() => setProtocol('legacy')}
          accessibilityRole="button"
        >
          <Text style={styles.protocolTitle}>Coleta cervical (protocolo atual)</Text>
          <Text style={styles.protocolDescription}>
            Mantém o fluxo existente de captura estática/dinâmica, gráficos e
            exportações.
          </Text>
        </TouchableOpacity>
        <Text style={styles.disclaimer}>
          O aplicativo é uma ferramenta de coleta e não fornece diagnóstico.
          Resultados devem ser interpretados por profissional qualificado.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F4F7F5',
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    gap: 16,
  },
  title: {
    color: '#142D25',
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
  },
  subtitle: {
    color: '#40564D',
    fontSize: 17,
    marginBottom: 8,
    textAlign: 'center',
  },
  protocolCard: {
    minHeight: 140,
    justifyContent: 'center',
    backgroundColor: '#075E3B',
    borderRadius: 18,
    padding: 20,
    gap: 8,
  },
  legacyCard: {
    backgroundColor: '#142D25',
  },
  protocolTitle: {
    color: '#FFFFFF',
    fontSize: 21,
    fontWeight: '800',
  },
  protocolDescription: {
    color: '#E4EFE9',
    fontSize: 15,
    lineHeight: 22,
  },
  disclaimer: {
    color: '#52645C',
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
    textAlign: 'center',
  },
});
