import React, { useState, useRef, useCallback } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Image,
  ScrollView,
} from 'react-native';
import * as FileSystem from 'expo-file-system';
import {
  Text,
  ActivityIndicator,
  Button,
  useTheme,
  Appbar,
} from 'react-native-paper';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import DocumentScanner from 'react-native-document-scanner-plugin';
import { performOcrOnImage } from '../services/ocr';
import type { RootStackParamList, ParsedReceiptData } from '../types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const THUMB_SIZE = 64;

interface CapturedPhoto {
  uri: string;
}

interface OcrResult {
  savedUri: string;
  ocrText: string;
  parsed: Partial<ParsedReceiptData>;
}

export default function ScanScreen() {
  const theme = useTheme();
  const navigation = useNavigation<Nav>();

  const [capturedPhotos, setCapturedPhotos] = useState<CapturedPhoto[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingProgress, setProcessingProgress] = useState({ current: 0, total: 0 });
  const [scanning, setScanning] = useState(false);

  // Queue of OCR results waiting to be reviewed one by one
  const pendingQueueRef = useRef<OcrResult[]>([]);

  // When screen regains focus (user saved/cancelled a form), navigate to next queued result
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

  const handleScan = useCallback(async () => {
    setScanning(true);
    try {
      const { scannedImages, status } = await DocumentScanner.scanDocument({
        croppedImageQuality: 100,
      });
      if (status === 'cancel' || !scannedImages || scannedImages.length === 0) return;
      setCapturedPhotos(prev => [...prev, ...scannedImages.map(uri => ({ uri }))]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Scan failed';
      Alert.alert('Scan Error', msg);
    } finally {
      setScanning(false);
    }
  }, []);

  const handleRemovePhoto = (index: number) => {
    setCapturedPhotos(prev => prev.filter((_, i) => i !== index));
  };

  const handleClearAll = () => {
    Alert.alert('Clear All', 'Remove all scanned photos?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => setCapturedPhotos([]) },
    ]);
  };

  const savePhoto = async (uri: string, index: number): Promise<string> => {
    const fileName = `receipt_${Date.now()}_${index}.jpg`;
    const destUri = FileSystem.documentDirectory + 'receipts/' + fileName;
    await FileSystem.makeDirectoryAsync(
      FileSystem.documentDirectory + 'receipts/',
      { intermediates: true }
    );
    await FileSystem.copyAsync({ from: uri, to: destUri });
    return destUri;
  };

  const handleProcessAll = useCallback(async () => {
    if (capturedPhotos.length === 0) return;
    setIsProcessing(true);
    setProcessingProgress({ current: 0, total: capturedPhotos.length });

    const results: OcrResult[] = [];
    let noApiKey = false;
    let lastApiError = '';

    for (let i = 0; i < capturedPhotos.length; i++) {
      setProcessingProgress({ current: i + 1, total: capturedPhotos.length });
      try {
        const savedUri = await savePhoto(capturedPhotos[i].uri, i);
        const { ocrText, parsed } = await performOcrOnImage(savedUri);
        results.push({ savedUri, ocrText, parsed });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'OCR failed';
        if (
          err instanceof Error &&
          (err.message === 'NO_API_KEY' ||
            err.message === 'NO_GOOGLE_API_KEY' ||
            err.message === 'NO_CLAUDE_API_KEY' ||
            err.message === 'NO_GEMINI_API_KEY' ||
            err.message === 'NO_OCRSPACE_API_KEY')
        ) {
          noApiKey = true;
          for (let j = i; j < capturedPhotos.length; j++) {
            try {
              const savedUri = await savePhoto(capturedPhotos[j].uri, j);
              results.push({ savedUri, ocrText: '', parsed: {} });
            } catch {
              // skip if save fails
            }
          }
          break;
        } else {
          if (!lastApiError) lastApiError = msg;
          console.warn(`Receipt ${i + 1} OCR failed: ${msg}`);
        }
      }
    }

    setIsProcessing(false);
    setCapturedPhotos([]);

    if (results.length === 0) {
      const detail = lastApiError ? `\n\nError: ${lastApiError}` : '\n\nCheck your API key in Settings.';
      Alert.alert('Processing Failed', `Could not process any receipts.${detail}`);
      return;
    }

    if (noApiKey) {
      Alert.alert(
        'OCR Not Configured',
        `No API key found. ${results.length} photo(s) saved — you can enter details manually.`
      );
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
  }, [capturedPhotos, navigation]);

  const handleManualEntry = () => {
    navigation.navigate('ReceiptForm', {});
  };

  // ─── Processing overlay ──────────────────────────────────────────────────────

  if (isProcessing) {
    return (
      <View style={[styles.container, styles.processingOverlay]}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={styles.processingText}>
          Scanning receipt {processingProgress.current} of {processingProgress.total}...
        </Text>
      </View>
    );
  }

  // ─── Main Screen ─────────────────────────────────────────────────────────────

  return (
    <View style={styles.container}>
      <Appbar.Header style={styles.appbar}>
        <Appbar.Content
          title={capturedPhotos.length > 0
            ? `${capturedPhotos.length} receipt${capturedPhotos.length > 1 ? 's' : ''} scanned`
            : 'Scan Receipts'}
          titleStyle={styles.appbarTitle}
        />
        <Appbar.Action icon="pencil" onPress={handleManualEntry} color="white" />
      </Appbar.Header>

      {/* Scanned thumbnails */}
      {capturedPhotos.length > 0 && (
        <View style={styles.thumbnailStrip}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.thumbnailScroll}
          >
            {capturedPhotos.map((photo, index) => (
              <View key={index} style={styles.thumbnailWrapper}>
                <Image source={{ uri: photo.uri }} style={styles.thumbnail} />
                <TouchableOpacity
                  style={styles.removeBadge}
                  onPress={() => handleRemovePhoto(index)}
                  hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                >
                  <Text style={styles.removeBadgeText}>✕</Text>
                </TouchableOpacity>
                <View style={styles.indexBadge}>
                  <Text style={styles.indexBadgeText}>{index + 1}</Text>
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Main content area */}
      <View style={styles.body}>
        {capturedPhotos.length === 0 ? (
          <View style={styles.emptyState}>
            <Text variant="headlineSmall" style={styles.emptyTitle}>Ready to Scan</Text>
            <Text variant="bodyMedium" style={styles.emptySubtitle}>
              Tap below to open the document scanner.{'\n'}
              It will auto-detect and straighten your receipt.
            </Text>
          </View>
        ) : (
          <View style={styles.emptyState}>
            <Text variant="bodyMedium" style={styles.emptySubtitle}>
              Scan more receipts or tap{'\n'}<Text style={{ fontWeight: 'bold', color: theme.colors.primary }}>Process All</Text> to extract data.
            </Text>
          </View>
        )}
      </View>

      {/* Action bar */}
      <View style={styles.actionBar}>
        {capturedPhotos.length > 0 && (
          <Button
            mode="outlined"
            onPress={handleClearAll}
            style={styles.clearButton}
            icon="delete-outline"
            compact
          >
            Clear
          </Button>
        )}

        <TouchableOpacity
          style={[styles.scanButtonWrap, scanning && styles.scanButtonDisabled]}
          onPress={handleScan}
          activeOpacity={0.75}
          disabled={scanning}
        >
          <View style={[styles.scanOuter, { borderColor: theme.colors.primary }]}>
            {scanning
              ? <ActivityIndicator size="small" color={theme.colors.primary} />
              : <View style={[styles.scanInner, { backgroundColor: theme.colors.primary }]} />}
          </View>
          <Text style={[styles.scanLabel, { color: theme.colors.primary }]}>
            {scanning ? 'Opening…' : capturedPhotos.length > 0 ? 'Add More' : 'Scan'}
          </Text>
        </TouchableOpacity>

        {capturedPhotos.length > 0 && (
          <Button
            mode="contained"
            onPress={handleProcessAll}
            style={[styles.processButton, { backgroundColor: theme.colors.primary }]}
            icon="text-recognition"
            compact
          >
            Process All
          </Button>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  appbar: { backgroundColor: '#1B5E20' },
  appbarTitle: { color: 'white', fontWeight: 'bold' },

  // Thumbnail strip
  thumbnailStrip: {
    backgroundColor: '#f5f5f5',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    paddingVertical: 8,
    height: THUMB_SIZE + 24,
  },
  thumbnailScroll: {
    paddingHorizontal: 12,
    gap: 8,
    alignItems: 'center',
  },
  thumbnailWrapper: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: 6,
    overflow: 'visible',
    position: 'relative',
  },
  thumbnail: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#4CAF50',
  },
  removeBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#f44336',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  removeBadgeText: { color: 'white', fontSize: 9, fontWeight: 'bold' },
  indexBadge: {
    position: 'absolute',
    bottom: 2,
    left: 2,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  indexBadgeText: { color: 'white', fontSize: 10, fontWeight: 'bold' },

  // Body
  body: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  emptyState: { alignItems: 'center', gap: 12 },
  emptyTitle: { color: '#333', fontWeight: 'bold' },
  emptySubtitle: { color: '#666', textAlign: 'center', lineHeight: 22 },

  // Action bar
  actionBar: {
    height: 110,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 16,
  },
  scanButtonWrap: { alignItems: 'center', gap: 4 },
  scanButtonDisabled: { opacity: 0.5 },
  scanOuter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scanInner: {
    width: 52,
    height: 52,
    borderRadius: 26,
  },
  scanLabel: { fontSize: 12, fontWeight: '600' },
  clearButton: { minWidth: 80 },
  processButton: { minWidth: 100 },

  // Processing overlay
  processingOverlay: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
    gap: 16,
  },
  processingText: { color: '#333', fontSize: 16, textAlign: 'center' },
});
