import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AdminPasswordModal from '../components/AdminPasswordModal';
import {
  clearCollections,
  getCollectionsMetadata,
  updateParticipantCollections,
} from '../utils/collectionStorage';
import { groupCollectionsByParticipant } from '../utils/participantCollections';

const formatDate = (timestamp) => {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? 'Data indisponível' : date.toLocaleString();
};

const formatMetric = (value) =>
  Number.isFinite(value) ? Number(value).toFixed(3) : '—';

function CollectionSummary({ collection }) {
  const readings = Array.isArray(collection.readings) ? collection.readings : [];
  const duration =
    collection.metrics?.durationSeconds ?? collection.durationSeconds ?? 0;
  const readingCount =
    collection.metrics?.readingCount ??
    collection.metrics?.fullSampleCount ??
    collection.readingCount ??
    readings.length;

  return (
    <View style={styles.collectionCard}>
      <Text style={styles.collectionProtocol}>
        {collection.protocol === 'postural'
          ? 'Protocolo postural avançado'
          : 'Coleta cervical'}
      </Text>
      <Text style={styles.collectionTitle}>
        {collection.testType || collection.condition || 'Teste sem nome'}
      </Text>
      <Text style={styles.collectionDetail}>
        {formatDate(collection.timestamp)}
      </Text>
      <Text style={styles.collectionDetail}>
        Coleta nº {collection.orderNumber ?? '—'} · ID: {collection.id}
      </Text>
      <Text style={styles.collectionDetail}>
        {collection.collectionType === 'padrao' ? 'Padrão' : 'Avaliação'} ·{' '}
        {Number(duration).toFixed(1)} s · {readingCount} leituras
      </Text>

      {collection.protocol === 'postural' ? (
        <>
          <Text style={styles.collectionDetail}>
            Condição: {collection.testType || 'Não informada'} · frequência
            efetiva: {formatMetric(collection.effectiveSamplingHz)} Hz
          </Text>
          <Text style={styles.collectionDetail}>
            RMS ML/AP/vertical: {formatMetric(collection.metrics?.axes?.ml?.rms)} /{' '}
            {formatMetric(collection.metrics?.axes?.ap?.rms)} /{' '}
            {formatMetric(collection.metrics?.axes?.vertical?.rms)} m/s²
          </Text>
          <Text style={styles.collectionDetail}>
            Jerk médio da magnitude:{' '}
            {formatMetric(collection.metrics?.jerkMeanMagnitude)} m/s³ ·
            amostras nativas: {collection.sensorReadingsCount ?? '—'}
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.collectionDetail}>
            Fases estática/dinâmica:{' '}
            {readings.filter(
              (reading) =>
                reading.phase === 'Estatico' || reading.phase === 'Estático'
            ).length}{' '}
            /{' '}
            {readings.filter(
              (reading) =>
                reading.phase === 'Dinamico' || reading.phase === 'Dinâmico'
            ).length}
          </Text>
          <Text style={styles.collectionDetail}>
            RMS dinâmico X/Y: {formatMetric(collection.metrics?.rmsX)} /{' '}
            {formatMetric(collection.metrics?.rmsY)} rad/s
          </Text>
        </>
      )}
    </View>
  );
}

export default function AssessmentsHistoryScreen({
  exportStatus,
  onBack,
  onCollectionsChanged,
  onExport,
  onExportParticipant,
  onParticipantUpdated,
  onDeleteParticipant,
  onViewDetails,
  onViewPosturalDetails,
}) {
  const [collections, setCollections] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [adminAction, setAdminAction] = useState(null);
  const [editingParticipant, setEditingParticipant] = useState(null);
  const [editedName, setEditedName] = useState('');
  const [editedDocumentId, setEditedDocumentId] = useState('');
  const [editedPosturalId, setEditedPosturalId] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [expandedParticipants, setExpandedParticipants] = useState({});
  const [exportingParticipantKey, setExportingParticipantKey] = useState(null);

  const participantGroups = useMemo(
    () => groupCollectionsByParticipant(collections),
    [collections]
  );
  const isExportingCollection =
    typeof exportStatus === 'string' &&
    exportStatus.startsWith('exporting-');

  useEffect(() => {
    let isMounted = true;

    getCollectionsMetadata()
      .then((savedCollections) => {
        if (isMounted) setCollections(savedCollections);
      })
      .catch((error) => {
        console.error('Falha ao carregar o histórico de avaliações:', error);
        if (isMounted) {
          Alert.alert(
            'Falha ao carregar histórico',
            error instanceof Error ? error.message : String(error)
          );
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const publishCollectionsChanged = (updatedCollections) => {
    setCollections(updatedCollections);
    onCollectionsChanged?.(updatedCollections.length, updatedCollections);
  };

  const confirmAdminAction = async () => {
    if (!adminAction) return false;

    try {
      const updatedCollections =
        adminAction.type === 'clear'
          ? (await clearCollections(), [])
          : await onDeleteParticipant(adminAction.participantKey);
      publishCollectionsChanged(updatedCollections);
      setAdminAction(null);
      return true;
    } catch (error) {
      console.error('Falha ao excluir indivíduo do histórico:', error);
      Alert.alert(
        'Falha ao excluir',
        error instanceof Error ? error.message : String(error)
      );
      return false;
    }
  };

  const beginEditing = (group) => {
    setEditingParticipant({
      key: group.key,
      participant: group.participant,
      hasPosturalCollections: group.collections.some(
        (collection) => collection.protocol === 'postural'
      ),
    });
    setEditedName(group.participant?.name ?? '');
    setEditedDocumentId(group.participant?.documentId ?? '');
    setEditedPosturalId(
      group.collections.find((collection) => collection.protocol === 'postural')
        ?.participant?.id ?? ''
    );
  };

  const saveEditedParticipant = async () => {
    const name = editedName.trim();
    if (!name) {
      Alert.alert('Nome obrigatório', 'Informe o nome do indivíduo.');
      return;
    }
    if (!editingParticipant) return;
    if (
      editingParticipant.hasPosturalCollections &&
      !editedPosturalId.trim()
    ) {
      Alert.alert(
        'Código obrigatório',
        'Informe o código anônimo usado pelo protocolo postural.'
      );
      return;
    }

    const participant = {
      ...editingParticipant.participant,
      name,
      documentId: editedDocumentId.trim(),
      posturalId: editedPosturalId.trim(),
    };
    setIsSavingEdit(true);
    try {
      const updatedCollections = await updateParticipantCollections(
        editingParticipant.key,
        participant
      );
      publishCollectionsChanged(updatedCollections);
      onParticipantUpdated?.(editingParticipant.key, participant);
      setEditingParticipant(null);
    } catch (error) {
      console.error('Falha ao atualizar o cadastro do indivíduo:', error);
      Alert.alert(
        'Falha ao salvar alterações',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const exportParticipant = async (format, group) => {
    if (exportingParticipantKey) return;
    setExportingParticipantKey(group.key);
    try {
      await onExportParticipant(format, group.key);
    } catch (error) {
      console.error(
        `Falha ao exportar coletas do indivíduo em ${format.toUpperCase()}:`,
        error
      );
      Alert.alert(
        'Falha ao exportar',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setExportingParticipantKey(null);
    }
  };

  const toggleParticipant = (key) => {
    setExpandedParticipants((current) => ({
      ...current,
      [key]: !current[key],
    }));
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#F4F7F5" />
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Voltar à tela de origem"
        >
          <Text style={styles.backButtonText}>‹  Voltar</Text>
        </TouchableOpacity>

        <Text style={styles.title}>Avaliações Salvas</Text>
        <Text style={styles.subtitle}>
          {collections.length}{' '}
          {collections.length === 1 ? 'avaliação' : 'avaliações'} em{' '}
          {participantGroups.length}{' '}
          {participantGroups.length === 1 ? 'indivíduo' : 'indivíduos'}
        </Text>

        {isLoading ? (
          <ActivityIndicator
            size="large"
            color="#075E3B"
            accessibilityLabel="Carregando avaliações"
          />
        ) : participantGroups.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              Nenhuma avaliação salva. As coletas concluídas aparecerão aqui.
            </Text>
          </View>
        ) : (
          participantGroups.map((group) => {
            const expanded = Boolean(expandedParticipants[group.key]);
            const cervicalCount = group.collections.filter(
              (collection) => collection.protocol !== 'postural'
            ).length;
            const posturalCount = group.collections.length - cervicalCount;
            const isExportingGroup = exportingParticipantKey === group.key;

            return (
              <View key={group.key} style={styles.participantCard}>
                <TouchableOpacity
                  style={styles.participantHeader}
                  onPress={() => toggleParticipant(group.key)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  accessibilityLabel={`${expanded ? 'Recolher' : 'Expandir'} coletas de ${group.participant?.name || 'indivíduo sem nome'}`}
                >
                  <View style={styles.participantHeaderCopy}>
                    <Text style={styles.participantName}>
                      {group.participant?.name || 'Indivíduo sem nome'}
                    </Text>
                    {group.participant?.documentId ? (
                      <Text style={styles.collectionDetail}>
                        CPF/RG: {group.participant.documentId}
                      </Text>
                    ) : null}
                    <Text style={styles.collectionDetail}>
                      {group.collections.length} coletas · cervical: {cervicalCount} ·
                      {' '}postural: {posturalCount}
                    </Text>
                  </View>
                  <Text style={styles.expandIcon}>{expanded ? '−' : '+'}</Text>
                </TouchableOpacity>

                <View style={styles.participantActions}>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => beginEditing(group)}
                    accessibilityRole="button"
                    accessibilityLabel={`Editar cadastro de ${group.participant?.name || 'indivíduo'}`}
                  >
                    <Text style={styles.actionButtonText}>Editar cadastro</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.deleteButton]}
                    onPress={() =>
                      setAdminAction({
                        type: 'participant',
                        participantKey: group.key,
                        name: group.participant?.name || 'indivíduo',
                        count: group.collections.length,
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Excluir ${group.participant?.name || 'indivíduo'} e suas coletas`}
                  >
                    <Text style={styles.deleteButtonText}>Excluir indivíduo</Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.exportHeading}>
                  Exportar todas as coletas deste indivíduo
                </Text>
                <View style={styles.exportRow}>
                  {['csv', 'xlsx'].map((format) => (
                    <TouchableOpacity
                      key={format}
                      style={[
                        styles.exportButton,
                        isExportingGroup && styles.disabledButton,
                      ]}
                      onPress={() => exportParticipant(format, group)}
                      disabled={Boolean(exportingParticipantKey)}
                      accessibilityRole="button"
                      accessibilityState={{
                        disabled: Boolean(exportingParticipantKey),
                      }}
                    >
                      <Text style={styles.exportButtonText}>
                        {isExportingGroup
                          ? 'Exportando…'
                          : `Exportar tudo (${format.toUpperCase()})`}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {expanded ? (
                  <View style={styles.collectionsList}>
                    {group.collections.map((collection) => (
                      <View key={collection.id} style={styles.collectionBlock}>
                        <CollectionSummary collection={collection} />
                        {collection.protocol === 'postural' ? (
                          <TouchableOpacity
                            style={styles.detailsButton}
                            onPress={() =>
                              onViewPosturalDetails?.(collection)
                            }
                            disabled={!onViewPosturalDetails}
                            accessibilityRole="button"
                            accessibilityLabel={`Visualizar gráficos e detalhes da coleta postural ${collection.orderNumber ?? ''}`}
                          >
                            <Text style={styles.detailsButtonText}>
                              Visualizar gráficos e detalhes
                            </Text>
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity
                            style={styles.detailsButton}
                            onPress={() => onViewDetails(collection)}
                            accessibilityRole="button"
                            accessibilityLabel={`Visualizar detalhes da coleta ${collection.orderNumber ?? ''}`}
                          >
                            <Text style={styles.detailsButtonText}>
                              Visualizar gráficos e detalhes
                            </Text>
                          </TouchableOpacity>
                        )}
                        <View style={styles.exportRow}>
                          {['xlsx', 'csv'].map((format) => (
                            <TouchableOpacity
                              key={format}
                              style={[
                                styles.exportButton,
                                isExportingCollection && styles.disabledButton,
                              ]}
                              onPress={() => onExport(format, collection)}
                              disabled={isExportingCollection}
                              accessibilityRole="button"
                              accessibilityState={{
                                disabled: isExportingCollection,
                              }}
                            >
                              <Text style={styles.exportButtonText}>
                                Exportar {format.toUpperCase()}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })
        )}

        {!isLoading && collections.length > 0 ? (
          <TouchableOpacity
            style={styles.clearAllButton}
            onPress={() => setAdminAction({ type: 'clear' })}
            accessibilityRole="button"
            accessibilityLabel="Limpar todo o histórico"
          >
            <Text style={styles.clearAllButtonText}>
              Limpar todo o histórico
            </Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>

      <AdminPasswordModal
        visible={adminAction !== null}
        title={
          adminAction?.type === 'clear'
            ? 'Limpar todo o histórico'
            : 'Excluir indivíduo'
        }
        message={
          adminAction?.type === 'clear'
            ? 'Digite a senha do administrador para apagar todas as coletas deste dispositivo.'
            : `Digite a senha do administrador para excluir ${adminAction?.name} e suas ${adminAction?.count} coletas de ambos os protocolos.`
        }
        confirmLabel="Excluir"
        submittingLabel="Excluindo..."
        onCancel={() => setAdminAction(null)}
        onConfirm={confirmAdminAction}
      />

      <Modal
        visible={editingParticipant !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingParticipant(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.editDialog}>
            <Text style={styles.editTitle}>Editar cadastro do indivíduo</Text>
            <Text style={styles.editHint}>
              As alterações serão aplicadas a todas as coletas cervicais e posturais deste indivíduo.
            </Text>
            <Text style={styles.editLabel}>Nome do indivíduo *</Text>
            <TextInput
              style={styles.editInput}
              value={editedName}
              onChangeText={setEditedName}
              placeholder="Nome completo"
              placeholderTextColor="#718078"
              autoCapitalize="words"
              editable={!isSavingEdit}
              accessibilityLabel="Nome do indivíduo"
            />
            <Text style={styles.editLabel}>CPF/RG (opcional)</Text>
            <TextInput
              style={styles.editInput}
              value={editedDocumentId}
              onChangeText={setEditedDocumentId}
              placeholder="CPF ou RG"
              placeholderTextColor="#718078"
              editable={!isSavingEdit}
              accessibilityLabel="CPF ou RG"
            />
            {editingParticipant?.hasPosturalCollections ? (
              <>
                <Text style={styles.editLabel}>
                  Código do participante no protocolo postural
                </Text>
                <TextInput
                  style={styles.editInput}
                  value={editedPosturalId}
                  onChangeText={setEditedPosturalId}
                  placeholder="Código anônimo"
                  placeholderTextColor="#718078"
                  autoCapitalize="characters"
                  editable={!isSavingEdit}
                  accessibilityLabel="Código do participante no protocolo postural"
                />
              </>
            ) : null}
            <View style={styles.editActions}>
              <TouchableOpacity
                style={styles.cancelEditButton}
                onPress={() => setEditingParticipant(null)}
                disabled={isSavingEdit}
                accessibilityRole="button"
              >
                <Text style={styles.cancelEditText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.saveEditButton,
                  isSavingEdit && styles.disabledButton,
                ]}
                onPress={saveEditedParticipant}
                disabled={isSavingEdit}
                accessibilityRole="button"
                accessibilityState={{ disabled: isSavingEdit }}
              >
                <Text style={styles.saveEditText}>
                  {isSavingEdit ? 'Salvando...' : 'Salvar alterações'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F4F7F5' },
  container: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
    gap: 14,
  },
  backButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  backButtonText: { color: '#075E3B', fontSize: 18, fontWeight: '700' },
  title: {
    color: '#142D25',
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: { color: '#40564D', fontSize: 15, textAlign: 'center' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4DFD9',
    borderRadius: 16,
    padding: 20,
  },
  emptyText: {
    color: '#40564D',
    fontSize: 16,
    lineHeight: 23,
    textAlign: 'center',
  },
  participantCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4DFD9',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  participantHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  participantHeaderCopy: { flex: 1, gap: 4 },
  participantName: { color: '#142D25', fontSize: 19, fontWeight: '700' },
  expandIcon: { color: '#075E3B', fontSize: 30, fontWeight: '700', padding: 8 },
  participantActions: { flexDirection: 'row', gap: 8 },
  actionButton: {
    flex: 1,
    minHeight: 42,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#E4EFE9',
    borderRadius: 9,
    paddingHorizontal: 8,
  },
  actionButtonText: { color: '#075E3B', fontSize: 13, fontWeight: '700' },
  deleteButton: { backgroundColor: '#FCE8E6' },
  deleteButtonText: { color: '#B42318', fontSize: 13, fontWeight: '700' },
  exportHeading: { color: '#40564D', fontSize: 13, fontWeight: '600' },
  collectionsList: { gap: 10 },
  collectionBlock: {
    borderTopWidth: 1,
    borderTopColor: '#D4DFD9',
    paddingTop: 10,
    gap: 8,
  },
  collectionCard: { gap: 5 },
  collectionProtocol: {
    color: '#075E3B',
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  collectionTitle: { color: '#142D25', fontSize: 16, fontWeight: '700' },
  collectionDetail: { color: '#40564D', fontSize: 13, lineHeight: 19 },
  exportRow: { flexDirection: 'row', gap: 8 },
  exportButton: {
    flex: 1,
    minHeight: 42,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#E4EFE9',
    borderWidth: 1,
    borderColor: '#C4D8CC',
    borderRadius: 9,
    paddingHorizontal: 6,
  },
  exportButtonText: {
    color: '#075E3B',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  detailsButton: {
    minHeight: 42,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#142D25',
    borderRadius: 9,
    paddingHorizontal: 10,
  },
  detailsButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  clearAllButton: {
    minHeight: 54,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#B42318',
    borderRadius: 14,
    marginTop: 8,
    paddingHorizontal: 16,
  },
  clearAllButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  disabledButton: { opacity: 0.55 },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  editDialog: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 22,
    gap: 12,
  },
  editTitle: { color: '#142D25', fontSize: 21, fontWeight: '700' },
  editHint: { color: '#40564D', fontSize: 14, lineHeight: 20 },
  editLabel: { color: '#263D34', fontSize: 14, fontWeight: '600' },
  editInput: {
    minHeight: 50,
    backgroundColor: '#F8FAF9',
    borderWidth: 1,
    borderColor: '#B9C9C0',
    borderRadius: 10,
    color: '#142D25',
    fontSize: 16,
    paddingHorizontal: 12,
  },
  editActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  cancelEditButton: {
    minHeight: 46,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  cancelEditText: { color: '#40564D', fontSize: 15, fontWeight: '600' },
  saveEditButton: {
    minHeight: 46,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#075E3B',
    borderRadius: 10,
    paddingHorizontal: 16,
  },
  saveEditText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});
