import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  Alert,
  Linking,
} from 'react-native';
import {
  Appbar,
  List,
  TextInput,
  Button,
  Text,
  Dialog,
  Portal,
  Surface,
  Divider,
  ActivityIndicator,
  useTheme,
  Chip,
  HelperText,
  ProgressBar,
} from 'react-native-paper';
import { getSettings, saveSettings } from '../services/ocr';
import { exportReceiptsToFile, syncReceiptsToHost, exportReceiptImages, deleteLocalReceiptImages } from '../services/sync';
import { checkForUpdates, downloadAndInstallUpdate, getCurrentVersion } from '../services/updater';
import { getReceiptCount, getAllReceipts, updateReceipt } from '../services/database';
import { uploadToImgbb } from '../services/imgbb';
import type { AppSettings, OcrProvider, UpdateCheckResult } from '../types';

export default function SettingsScreen() {
  const theme = useTheme();

  const [settings, setSettings] = useState<AppSettings>({ hostUrl: '', googleVisionApiKey: '', claudeApiKey: '', geminiApiKey: '', ocrSpaceApiKey: '', selectedOcrProvider: 'google', imgbbApiKey: '' });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [receiptCount, setReceiptCount] = useState(0);

  // Update check state
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [updateDialogVisible, setUpdateDialogVisible] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadPercent, setDownloadPercent] = useState(0);

  // Sync state
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');

  // Export state
  const [exporting, setExporting] = useState(false);
  const [exportingImages, setExportingImages] = useState(false);
  const [imageExportProgress, setImageExportProgress] = useState<{ current: number; total: number } | null>(null);

  // ImgBB backup state
  const [uploadingImgbb, setUploadingImgbb] = useState(false);
  const [imgbbProgress, setImgbbProgress] = useState<{ current: number; total: number } | null>(null);

  // API key visibility
  const [showGoogleKey, setShowGoogleKey] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showOcrSpaceKey, setShowOcrSpaceKey] = useState(false);

  useEffect(() => {
    loadSettings();
    getReceiptCount().then(setReceiptCount);
  }, []);

  const loadSettings = async () => {
    const s = await getSettings();
    setSettings(s);
  };

  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      await saveSettings(settings);
      setDirty(false);
      Alert.alert('Saved', 'Settings saved successfully.');
    } catch {
      Alert.alert('Error', 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async (format: 'json' | 'csv') => {
    setExporting(true);
    try {
      await exportReceiptsToFile(format);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Export failed';
      Alert.alert('Export Error', msg);
    } finally {
      setExporting(false);
    }
  };

  const handleSync = async () => {
    if (!settings.hostUrl) {
      Alert.alert('Not Configured', 'Please enter a Host URL and save settings first.');
      return;
    }
    setSyncing(true);
    setSyncMsg('');
    try {
      const result = await syncReceiptsToHost();
      setSyncMsg(result.message);
      if (result.success) {
        Alert.alert('Sync Complete', result.message);
      } else {
        Alert.alert('Sync Failed', result.message);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      Alert.alert('Sync Error', msg);
    } finally {
      setSyncing(false);
    }
  };

  const handleExportImages = async () => {
    setExportingImages(true);
    setImageExportProgress(null);
    try {
      const { exported, skipped } = await exportReceiptImages((current, total) =>
        setImageExportProgress({ current, total })
      );
      if (exported === 0 && skipped === 0) {
        Alert.alert('No Images', 'No receipt images found to export.');
        return;
      }
      const msg = skipped > 0
        ? `${exported} image${exported !== 1 ? 's' : ''} exported, ${skipped} skipped (file missing).`
        : `${exported} image${exported !== 1 ? 's' : ''} exported successfully.`;
      Alert.alert('Export Complete', msg + '\n\nDelete local copies to free up storage?', [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteLocalReceiptImages();
            Alert.alert('Deleted', 'Local receipt images have been removed.');
          },
        },
      ]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Image export failed';
      if (msg !== 'Storage permission denied') {
        Alert.alert('Export Error', msg);
      }
    } finally {
      setExportingImages(false);
      setImageExportProgress(null);
    }
  };

  const handleUploadToImgbb = async () => {
    if (!settings.imgbbApiKey) {
      Alert.alert('Not Configured', 'Please enter your ImgBB API key in the Image Backup section first.');
      return;
    }
    setUploadingImgbb(true);
    setImgbbProgress(null);
    try {
      const all = await getAllReceipts();
      const pending = all.filter(r => r.imageUri && !r.cloudinaryUrl);
      if (pending.length === 0) {
        Alert.alert('Nothing to Upload', 'All receipt images are already backed up.');
        return;
      }
      let done = 0;
      let failed = 0;
      setImgbbProgress({ current: 0, total: pending.length });
      for (const r of pending) {
        try {
          const url = await uploadToImgbb(r.imageUri);
          await updateReceipt(r.id, { cloudinaryUrl: url });
        } catch {
          failed++;
        }
        done++;
        setImgbbProgress({ current: done, total: pending.length });
      }
      const succeeded = pending.length - failed;
      Alert.alert('Upload Complete', `${succeeded} image${succeeded !== 1 ? 's' : ''} uploaded to ImgBB${failed > 0 ? `, ${failed} failed` : ''}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      Alert.alert('Upload Error', msg);
    } finally {
      setUploadingImgbb(false);
      setImgbbProgress(null);
    }
  };

  const handleCheckUpdate = async () => {
    if (!settings.hostUrl) {
      Alert.alert('Not Configured', 'Please enter a Host URL to check for updates.');
      return;
    }
    setCheckingUpdate(true);
    try {
      const result = await checkForUpdates();
      setUpdateResult(result);
      setUpdateDialogVisible(true);
    } catch (err: unknown) {
      setUpdateResult({ hasUpdate: false, currentVersion: '', error: 'Could not reach server. Make sure Host URL is correct and the server is running.' });
      setUpdateDialogVisible(true);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadUpdate = async () => {
    if (!updateResult?.downloadUrl) return;
    setUpdateDialogVisible(false);
    try {
      await downloadAndInstallUpdate(updateResult.downloadUrl, () => {});
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not open download link.';
      Alert.alert('Update Failed', msg);
    }
  };

  return (
    <View style={styles.container}>
      <Appbar.Header style={styles.appbar}>
        <Appbar.Content title="Settings" titleStyle={styles.appbarTitle} />
      </Appbar.Header>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>

        {/* ─── OCR Configuration ──────────────────────────────────────────── */}
        <Surface style={styles.section} elevation={1}>
          <List.Subheader style={styles.subheader}>OCR Configuration</List.Subheader>
          <Divider />
          <View style={styles.sectionContent}>
            <Text variant="bodySmall" style={styles.hint}>
              Enter your API keys below, then select which provider to use for scanning receipts.
            </Text>

            {/* Google Vision */}
            <TextInput
              label="Google Vision API Key"
              value={settings.googleVisionApiKey}
              onChangeText={v => { setSettings(s => ({ ...s, googleVisionApiKey: v })); setDirty(true); }}
              mode="outlined"
              secureTextEntry={!showGoogleKey}
              style={styles.input}
              right={
                <TextInput.Icon
                  icon={showGoogleKey ? 'eye-off' : 'eye'}
                  onPress={() => setShowGoogleKey(v => !v)}
                />
              }
              placeholder="AIza..."
            />

            {/* Claude API */}
            <TextInput
              label="Claude API Key"
              value={settings.claudeApiKey}
              onChangeText={v => { setSettings(s => ({ ...s, claudeApiKey: v })); setDirty(true); }}
              mode="outlined"
              secureTextEntry={!showApiKey}
              style={[styles.input, { marginTop: 8 }]}
              right={
                <TextInput.Icon
                  icon={showApiKey ? 'eye-off' : 'eye'}
                  onPress={() => setShowApiKey(v => !v)}
                />
              }
              placeholder="sk-ant-..."
            />

            {/* Gemini API */}
            <TextInput
              label="Gemini API Key"
              value={settings.geminiApiKey}
              onChangeText={v => { setSettings(s => ({ ...s, geminiApiKey: v })); setDirty(true); }}
              mode="outlined"
              secureTextEntry={!showGeminiKey}
              style={[styles.input, { marginTop: 8 }]}
              right={
                <TextInput.Icon
                  icon={showGeminiKey ? 'eye-off' : 'eye'}
                  onPress={() => setShowGeminiKey(v => !v)}
                />
              }
              placeholder="AIza... (from aistudio.google.com)"
            />
            <HelperText type="info" style={{ marginTop: -4 }}>
              Free tier (1 500 req/day). Used for image &amp; PDF scanning, and PDF import.{'\n'}
              To get a key: aistudio.google.com → "Get API key" → "Create API key". The key starts with "AIza".
            </HelperText>

            {/* OCR.space API */}
            <TextInput
              label="OCR.space API Key"
              value={settings.ocrSpaceApiKey}
              onChangeText={v => { setSettings(s => ({ ...s, ocrSpaceApiKey: v })); setDirty(true); }}
              mode="outlined"
              secureTextEntry={!showOcrSpaceKey}
              style={[styles.input, { marginTop: 8 }]}
              right={
                <TextInput.Icon
                  icon={showOcrSpaceKey ? 'eye-off' : 'eye'}
                  onPress={() => setShowOcrSpaceKey(v => !v)}
                />
              }
              placeholder="helloworld or from ocr.space/ocrapi"
            />
            <HelperText type="info" style={{ marginTop: -4 }}>
              Free tier (25 000 calls/month). Supports images &amp; PDF.{'\n'}
              Get a free key at ocr.space/ocrapi (use "helloworld" for testing).
            </HelperText>

            {/* Provider selector */}
            <Text variant="bodySmall" style={[styles.hint, { marginTop: 16, marginBottom: 8 }]}>
              Select OCR provider to use:
            </Text>
            <View style={styles.providerRow}>
              {(['google', 'gemini', 'ocrspace', 'claude'] as OcrProvider[]).map(provider => {
                const selected = settings.selectedOcrProvider === provider;
                const hasKey = provider === 'google'
                  ? !!settings.googleVisionApiKey
                  : provider === 'gemini'
                  ? !!settings.geminiApiKey
                  : provider === 'ocrspace'
                  ? !!settings.ocrSpaceApiKey
                  : !!settings.claudeApiKey;
                const label = provider === 'google' ? 'Google Vision'
                  : provider === 'gemini' ? 'Gemini (Free)'
                  : provider === 'ocrspace' ? 'OCR.space'
                  : 'Claude';
                return (
                  <Chip
                    key={provider}
                    selected={selected}
                    onPress={() => { setSettings(s => ({ ...s, selectedOcrProvider: provider })); setDirty(true); }}
                    icon={selected ? 'check-circle' : hasKey ? 'circle-outline' : 'alert-circle-outline'}
                    style={[styles.providerChip, selected && { backgroundColor: theme.colors.primaryContainer }]}
                    textStyle={selected ? { color: theme.colors.onPrimaryContainer, fontWeight: 'bold' } : undefined}
                  >
                    {label}
                  </Chip>
                );
              })}
            </View>

            {!settings.googleVisionApiKey && !settings.claudeApiKey && !settings.geminiApiKey && !settings.ocrSpaceApiKey && (
              <HelperText type="info">
                Without an API key, you can still add receipts manually.
              </HelperText>
            )}
            {settings.selectedOcrProvider === 'google' && !settings.googleVisionApiKey && (
              <HelperText type="error">
                Google Vision is selected but no API key is entered.
              </HelperText>
            )}
            {settings.selectedOcrProvider === 'gemini' && !settings.geminiApiKey && (
              <HelperText type="error">
                Gemini is selected but no API key is entered.
              </HelperText>
            )}
            {settings.selectedOcrProvider === 'ocrspace' && !settings.ocrSpaceApiKey && (
              <HelperText type="error">
                OCR.space is selected but no API key is entered.
              </HelperText>
            )}
            {settings.selectedOcrProvider === 'claude' && !settings.claudeApiKey && (
              <HelperText type="error">
                Claude is selected but no API key is entered.
              </HelperText>
            )}
          </View>
        </Surface>

        {/* ─── Image Backup (ImgBB) ───────────────────────────────────────── */}
        <Surface style={styles.section} elevation={1}>
          <List.Subheader style={styles.subheader}>Image Backup (ImgBB)</List.Subheader>
          <Divider />
          <View style={styles.sectionContent}>
            <Text variant="bodySmall" style={styles.hint}>
              Automatically upload receipt images to ImgBB (free, no expiry).{'\n'}
              Sign up at imgbb.com → Account → API to get your key.
            </Text>
            <TextInput
              label="ImgBB API Key"
              value={settings.imgbbApiKey}
              onChangeText={v => { setSettings(s => ({ ...s, imgbbApiKey: v.trim() })); setDirty(true); }}
              mode="outlined"
              style={styles.input}
              placeholder="your-imgbb-api-key"
              autoCapitalize="none"
              secureTextEntry
            />
            <HelperText type="info" style={{ marginTop: -4 }}>
              Images upload automatically after each scan or import when configured.
            </HelperText>
          </View>
        </Surface>

        <Surface style={styles.section} elevation={1}>
          <List.Subheader style={styles.subheader}>Host Configuration</List.Subheader>
          <Divider />
          <View style={styles.sectionContent}>
            <Text variant="bodySmall" style={styles.hint}>
              Your server URL for syncing receipts and checking for app updates.
              Example: https://myserver.com
            </Text>
            <TextInput
              label="Host URL"
              value={settings.hostUrl}
              onChangeText={v => { setSettings(s => ({ ...s, hostUrl: v })); setDirty(true); }}
              mode="outlined"
              style={styles.input}
              placeholder="https://your-server.com"
              keyboardType="url"
              autoCapitalize="none"
              left={<TextInput.Icon icon="server" />}
            />
            <Text variant="bodySmall" style={styles.apiNote}>
              Expected endpoints:{'\n'}
              {'  '}POST /api/receipts/sync — receive receipt data{'\n'}
              {'  '}GET /api/version — return version info
            </Text>
          </View>
        </Surface>

        {/* Save Settings Button */}
        {dirty && (
          <Button
            mode="contained"
            onPress={handleSaveSettings}
            loading={saving}
            disabled={saving}
            style={[styles.saveButton, { backgroundColor: theme.colors.primary }]}
            icon="content-save"
          >
            Save Settings
          </Button>
        )}

        {/* ─── Data Export ────────────────────────────────────────────────── */}
        <Surface style={styles.section} elevation={1}>
          <List.Subheader style={styles.subheader}>Data Export</List.Subheader>
          <Divider />
          <View style={styles.sectionContent}>
            <Text variant="bodySmall" style={styles.hint}>
              {receiptCount} receipt{receiptCount !== 1 ? 's' : ''} stored locally.
              Export to share via email, Drive, or other apps.
            </Text>
            <View style={styles.buttonRow}>
              <Button
                mode="outlined"
                onPress={() => handleExport('csv')}
                loading={exporting}
                disabled={exporting || exportingImages || receiptCount === 0}
                icon="file-delimited"
                style={styles.halfButton}
              >
                Export CSV
              </Button>
              <Button
                mode="outlined"
                onPress={() => handleExport('json')}
                loading={exporting}
                disabled={exporting || exportingImages || receiptCount === 0}
                icon="code-json"
                style={styles.halfButton}
              >
                Export JSON
              </Button>
            </View>
            <Button
              mode="outlined"
              onPress={handleExportImages}
              loading={exportingImages}
              disabled={exporting || exportingImages || receiptCount === 0}
              icon="image-multiple"
              style={styles.fullButton}
            >
              {exportingImages && imageExportProgress
                ? `Exporting ${imageExportProgress.current} / ${imageExportProgress.total}…`
                : 'Export Images'}
            </Button>
            {exportingImages && imageExportProgress && (
              <ProgressBar
                progress={imageExportProgress.current / imageExportProgress.total}
                style={{ marginTop: 8 }}
              />
            )}
            <Button
              mode="outlined"
              onPress={handleUploadToImgbb}
              loading={uploadingImgbb}
              disabled={exporting || exportingImages || uploadingImgbb || receiptCount === 0}
              icon="cloud-upload"
              style={[styles.fullButton, { marginTop: 8 }]}
            >
              {uploadingImgbb && imgbbProgress
                ? `Uploading ${imgbbProgress.current} / ${imgbbProgress.total}…`
                : 'Backup Images to ImgBB'}
            </Button>
            {uploadingImgbb && imgbbProgress && (
              <ProgressBar
                progress={imgbbProgress.current / imgbbProgress.total}
                style={{ marginTop: 8 }}
              />
            )}
          </View>
        </Surface>

        {/* ─── Sync to Host ───────────────────────────────────────────────── */}
        <Surface style={styles.section} elevation={1}>
          <List.Subheader style={styles.subheader}>Sync to Host</List.Subheader>
          <Divider />
          <View style={styles.sectionContent}>
            <Text variant="bodySmall" style={styles.hint}>
              Send all receipt data to your configured host server.
            </Text>
            <Button
              mode="contained-tonal"
              onPress={handleSync}
              loading={syncing}
              disabled={syncing || !settings.hostUrl}
              icon="cloud-upload"
              style={styles.fullButton}
            >
              {syncing ? 'Syncing...' : 'Sync Receipts to Host'}
            </Button>
            {syncMsg ? (
              <Text variant="bodySmall" style={styles.syncMsg}>{syncMsg}</Text>
            ) : null}
          </View>
        </Surface>

        {/* ─── App Updates ────────────────────────────────────────────────── */}
        <Surface style={styles.section} elevation={1}>
          <List.Subheader style={styles.subheader}>App Updates</List.Subheader>
          <Divider />
          <View style={styles.sectionContent}>
            <View style={styles.versionRow}>
              <Text variant="bodyMedium">Current Version</Text>
              <Chip icon="tag">{getCurrentVersion()}</Chip>
            </View>
            <Text variant="bodySmall" style={styles.hint}>
              Check your host server for a newer version of this app.
            </Text>
            <Button
              mode="contained-tonal"
              onPress={handleCheckUpdate}
              loading={checkingUpdate}
              disabled={checkingUpdate}
              icon="update"
              style={styles.fullButton}
            >
              {checkingUpdate ? 'Checking...' : 'Check for Updates'}
            </Button>
            {!settings.hostUrl && (
              <HelperText type="info">
                Configure a Host URL above to enable update checks.
              </HelperText>
            )}
          </View>
        </Surface>

        <View style={styles.footer}>
          <Text variant="bodySmall" style={styles.footerText}>
            ScanReceipt v{getCurrentVersion()}
          </Text>
        </View>
      </ScrollView>

      {/* ─── Update Dialog ──────────────────────────────────────────────────── */}
      <Portal>
        <Dialog visible={updateDialogVisible} onDismiss={() => setUpdateDialogVisible(false)}>
          <Dialog.Title>
            {updateResult?.hasUpdate ? 'Update Available' : updateResult?.error ? 'Check Failed' : 'Up to Date'}
          </Dialog.Title>
          <Dialog.Content>
            {updateResult?.hasUpdate ? (
              <>
                <Text variant="bodyMedium">
                  Version {updateResult.latestVersion} is available
                  {updateResult.mandatory ? ' (required update)' : ''}.
                </Text>
                {updateResult.releaseNotes ? (
                  <Text variant="bodySmall" style={styles.releaseNotes}>
                    {updateResult.releaseNotes}
                  </Text>
                ) : null}
              </>
            ) : updateResult?.error ? (
              <Text variant="bodyMedium" style={styles.errorText}>
                {updateResult.error}
              </Text>
            ) : (
              <Text variant="bodyMedium">
                You are running the latest version ({updateResult?.currentVersion}).
              </Text>
            )}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setUpdateDialogVisible(false)}>
              {updateResult?.hasUpdate ? 'Later' : 'OK'}
            </Button>
            {updateResult?.hasUpdate && updateResult.downloadUrl ? (
              <Button onPress={handleDownloadUpdate} textColor={theme.colors.primary}>
                Download & Install
              </Button>
            ) : null}
          </Dialog.Actions>
        </Dialog>

        {/* ─── Download Progress Dialog ────────────────────────────────────────── */}
        <Dialog visible={downloading} dismissable={false}>
          <Dialog.Title>Downloading Update...</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
              {downloadPercent < 100
                ? `Downloading: ${downloadPercent}%`
                : 'Installing — follow the on-screen prompt.'}
            </Text>
            <ProgressBar
              progress={downloadPercent / 100}
              color={theme.colors.primary}
              style={{ height: 8, borderRadius: 4 }}
            />
          </Dialog.Content>
        </Dialog>
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F5F5' },
  appbar: { backgroundColor: '#1B5E20' },
  appbarTitle: { color: 'white', fontWeight: 'bold' },
  scroll: { flex: 1 },
  scrollContent: { padding: 12, gap: 12, paddingBottom: 40 },
  section: { borderRadius: 8, backgroundColor: 'white', overflow: 'hidden' },
  subheader: { color: '#1B5E20', fontWeight: 'bold' },
  sectionContent: { padding: 16, gap: 8 },
  hint: { color: '#666', lineHeight: 18 },
  apiNote: { color: '#888', fontFamily: 'monospace', fontSize: 11, lineHeight: 18 },
  input: { backgroundColor: 'white' },
  saveButton: { borderRadius: 8 },
  buttonRow: { flexDirection: 'row', gap: 8 },
  halfButton: { flex: 1 },
  fullButton: { marginTop: 4 },
  versionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  syncMsg: { color: '#555', marginTop: 4 },
  providerRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  providerChip: { flex: 1 },
  footer: { alignItems: 'center', paddingVertical: 16 },
  footerText: { color: '#999' },
  releaseNotes: { color: '#555', marginTop: 8 },
  errorText: { color: '#C62828' },
});
