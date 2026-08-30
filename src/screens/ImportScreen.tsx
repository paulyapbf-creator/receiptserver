import React, { useState, useRef, useCallback } from 'react';
import {
  View,
  StyleSheet,
  Alert,
  Image,
  FlatList,
  TouchableOpacity,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import {
  Text,
  ActivityIndicator,
  Button,
  useTheme,
  Appbar,
  Surface,
} from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { performOcrOnFile } from '../services/ocr';
import type { RootStackParamList, ParsedReceiptData } from '../types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

interface PickedFile {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
}

interface OcrResult {
  savedUri: string;
  ocrText: string;
  parsed: Partial<ParsedReceiptData>;
  originalName: string;
}

const IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic'];

function isImage(mimeType: string) {
  return IMAGE_TYPES.includes(mimeType.toLowerCase());
}

function fileSizeLabel(bytes?: number) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ImportScreen() {
  const theme = useTheme();
  const navigation = useNavigation<Nav>();

  const [pickedFiles, setPickedFiles] = useState<PickedFile[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingProgress, setProcessingProgress] = useState({ current: 0, total: 0 });

  const pendingQueueRef = useRef<OcrResult[]>([]);

  // When screen regains focus after ReceiptForm, navigate to next queued result
  useFocusEffect(
    useCallback(() => {
      if (pendingQueueRef.current.length > 0) {
        const next = pendingQueueRef.current.shift()!;
        navigation.navigate('ReceiptForm', {
          preFilledData: {
            ...next.parsed,
            imageUri: next.savedUri,
            rawOcrText: next.ocrText || undefined,
          },
        });
      }
    }, [navigation])
  );

  const handlePickFiles = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'application/pdf'],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;

      const newFiles: PickedFile[] = result.assets.map(asset => ({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType ?? 'application/octet-stream',
        size: asset.size,
      }));

      // Deduplicate by name+size
      setPickedFiles(prev => {
        const existing = new Set(prev.map(f => f.name + f.size));
        return [...prev, ...newFiles.filter(f => !existing.has(f.name + f.size))];
      });
    } catch {
      Alert.alert('Error', 'Failed to pick files. Please try again.');
    }
  };

  const handleRemoveFile = (index: number) => {
    setPickedFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleClearAll = () => {
    Alert.alert('Clear All', 'Remove all selected files?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => setPickedFiles([]) },
    ]);
  };

  const saveFile = async (uri: string, mimeType: string, index: number): Promise<string> => {
    const ext = mimeType === 'application/pdf' ? 'pdf'
      : mimeType.includes('png') ? 'png'
      : 'jpg';
    const fileName = `receipt_${Date.now()}_${index}.${ext}`;
    const destUri = FileSystem.documentDirectory + 'receipts/' + fileName;
    await FileSystem.makeDirectoryAsync(
      FileSystem.documentDirectory + 'receipts/',
      { intermediates: true }
    );
    await FileSystem.copyAsync({ from: uri, to: destUri });
    return destUri;
  };

  const handleProcessAll = useCallback(async () => {
    if (pickedFiles.length === 0) return;
    setIsProcessing(true);
    setProcessingProgress({ current: 0, total: pickedFiles.length });

    const results: OcrResult[] = [];
    let noApiKey = false;
    let pdfWithoutKey = false;
    let lastApiError = '';

    for (let i = 0; i < pickedFiles.length; i++) {
      const file = pickedFiles[i];
      setProcessingProgress({ current: i + 1, total: pickedFiles.length });
      try {
        const savedUri = await saveFile(file.uri, file.mimeType, i);
        const { ocrText, parsed } = await performOcrOnFile(savedUri, file.mimeType);
        results.push({ savedUri, ocrText, parsed, originalName: file.name });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'NO_API_KEY' || msg === 'NO_GOOGLE_API_KEY' || msg === 'NO_CLAUDE_API_KEY' || msg === 'NO_GEMINI_API_KEY') {
          noApiKey = true;
          for (let j = i; j < pickedFiles.length; j++) {
            try {
              const savedUri = await saveFile(pickedFiles[j].uri, pickedFiles[j].mimeType, j);
              results.push({ savedUri, ocrText: '', parsed: {}, originalName: pickedFiles[j].name });
            } catch { /* skip */ }
          }
          break;
        } else if (msg === 'PDF_NO_API_KEY') {
          pdfWithoutKey = true;
        } else {
          // Capture actual API error for display
          if (!lastApiError) lastApiError = msg;
          console.warn(`File "${file.name}" OCR failed: ${msg}`);
        }
      }
    }

    setIsProcessing(false);
    setPickedFiles([]);

    if (pdfWithoutKey && results.length === 0) {
      Alert.alert(
        'API Key Required for PDF',
        'PDF extraction requires a Gemini API key (free at aistudio.google.com) or a Claude API key. Add one in Settings, or use image files (JPG, PNG) with Google Vision.'
      );
      return;
    }

    if (results.length === 0) {
      const detail = lastApiError
        ? `\n\nError: ${lastApiError}`
        : '\n\nMake sure your API key in Settings is correct (Gemini keys start with "AIza").';
      Alert.alert('Processing Failed', `Could not extract data from any file.${detail}`);
      return;
    }

    if (noApiKey) {
      Alert.alert('OCR Not Configured', `No API key found. ${results.length} file(s) saved — you can enter details manually.`);
    } else if (pdfWithoutKey) {
      Alert.alert('Some PDFs Skipped', `PDFs were skipped (Gemini or Claude API key required). ${results.length} other file(s) processed.`);
    }

    const [first, ...rest] = results;
    pendingQueueRef.current = rest;
    navigation.navigate('ReceiptForm', {
      preFilledData: {
        ...first.parsed,
        imageUri: first.savedUri,
        rawOcrText: first.ocrText || undefined,
      },
    });
  }, [pickedFiles, navigation]);

  const handleManualEntry = () => {
    navigation.navigate('ReceiptForm', {});
  };

  // ─── Processing overlay ──────────────────────────────────────────────────────

  if (isProcessing) {
    return (
      <View style={styles.processingOverlay}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={styles.processingText}>
          Processing file {processingProgress.current} of {processingProgress.total}…
        </Text>
      </View>
    );
  }

  // ─── Render file row ─────────────────────────────────────────────────────────

  const renderFile = ({ item, index }: { item: PickedFile; index: number }) => (
    <Surface style={styles.fileRow} elevation={1}>
      <View style={styles.fileThumb}>
        {isImage(item.mimeType) ? (
          <Image source={{ uri: item.uri }} style={styles.thumbImage} resizeMode="cover" />
        ) : (
          <View style={styles.thumbPdf}>
            <MaterialCommunityIcons name="file-pdf-box" size={36} color="#E53935" />
          </View>
        )}
      </View>
      <View style={styles.fileMeta}>
        <Text variant="bodyMedium" numberOfLines={1} style={styles.fileName}>
          {item.name}
        </Text>
        <Text variant="bodySmall" style={styles.fileDetail}>
          {item.mimeType === 'application/pdf' ? 'PDF' : 'Image'}
          {item.size ? `  •  ${fileSizeLabel(item.size)}` : ''}
        </Text>
      </View>
      <TouchableOpacity
        style={styles.removeBtn}
        onPress={() => handleRemoveFile(index)}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <MaterialCommunityIcons name="close-circle" size={22} color="#999" />
      </TouchableOpacity>
    </Surface>
  );

  // ─── Main view ───────────────────────────────────────────────────────────────

  return (
    <View style={styles.container}>
      <Appbar.Header style={styles.appbar}>
        <Appbar.Content
          title={pickedFiles.length > 0
            ? `${pickedFiles.length} file${pickedFiles.length > 1 ? 's' : ''} selected`
            : 'Import Files'}
          titleStyle={styles.appbarTitle}
        />
        {pickedFiles.length > 0 && (
          <Appbar.Action icon="delete-outline" onPress={handleClearAll} color="white" />
        )}
        <Appbar.Action icon="pencil" onPress={handleManualEntry} color="white" />
      </Appbar.Header>

      {pickedFiles.length === 0 ? (
        // ─── Empty state ──────────────────────────────────────────────────────
        <View style={styles.emptyState}>
          <MaterialCommunityIcons name="file-import-outline" size={72} color="#C8E6C9" />
          <Text variant="headlineSmall" style={styles.emptyTitle}>Import Receipts</Text>
          <Text variant="bodyMedium" style={styles.emptyHint}>
            Select receipt files from your device.{'\n'}
            Supports JPG, PNG, and PDF.
          </Text>
          <Text variant="bodySmall" style={styles.emptyNote}>
            PDFs require a Gemini API key (free) or Claude API key — see Settings.
          </Text>
          <Button
            mode="contained"
            onPress={handlePickFiles}
            icon="folder-open"
            style={styles.pickButton}
            contentStyle={styles.pickButtonContent}
          >
            Pick Files
          </Button>
          <Button
            mode="outlined"
            onPress={handleManualEntry}
            style={styles.manualButton}
          >
            Manual Entry
          </Button>
        </View>
      ) : (
        // ─── File list ────────────────────────────────────────────────────────
        <FlatList
          data={pickedFiles}
          keyExtractor={(_, i) => String(i)}
          renderItem={renderFile}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        />
      )}

      {pickedFiles.length > 0 && (
        <View style={styles.bottomBar}>
          <Button
            mode="outlined"
            onPress={handlePickFiles}
            icon="plus"
            style={styles.addMoreButton}
            textColor={theme.colors.primary}
          >
            Add More
          </Button>
          <Button
            mode="contained"
            onPress={handleProcessAll}
            icon="text-recognition"
            style={[styles.processButton, { backgroundColor: theme.colors.primary }]}
          >
            Process All
          </Button>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F5F5' },
  appbar: { backgroundColor: '#1B5E20' },
  appbarTitle: { color: 'white', fontWeight: 'bold' },

  // Empty state
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    gap: 12,
  },
  emptyTitle: { color: '#1B5E20', fontWeight: 'bold', textAlign: 'center' },
  emptyHint: { color: '#555', textAlign: 'center', lineHeight: 22 },
  emptyNote: { color: '#999', textAlign: 'center', fontStyle: 'italic' },
  pickButton: { backgroundColor: '#1B5E20', width: '80%', marginTop: 8 },
  pickButtonContent: { paddingVertical: 4 },
  manualButton: { width: '80%' },

  // File list
  listContent: { padding: 12 },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    backgroundColor: '#fff',
    padding: 10,
    gap: 12,
  },
  fileThumb: {
    width: 56,
    height: 56,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#F5F5F5',
  },
  thumbImage: { width: 56, height: 56 },
  thumbPdf: {
    width: 56,
    height: 56,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFEBEE',
    borderRadius: 8,
  },
  fileMeta: { flex: 1 },
  fileName: { fontWeight: '600', color: '#1a1a1a' },
  fileDetail: { color: '#888', marginTop: 2 },
  removeBtn: { padding: 4 },

  // Bottom bar
  bottomBar: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
  },
  addMoreButton: { flex: 1, borderColor: '#1B5E20' },
  processButton: { flex: 2 },

  // Processing overlay
  processingOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
    gap: 16,
  },
  processingText: { color: '#555', fontSize: 16, textAlign: 'center' },
});
