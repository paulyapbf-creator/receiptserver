import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { PaperProvider, MD3LightTheme } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import HomeScreen from './src/screens/HomeScreen';
import ScanScreen from './src/screens/ScanScreen';
import ImportScreen from './src/screens/ImportScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import ReceiptFormScreen from './src/screens/ReceiptFormScreen';
import TripScreen from './src/screens/TripScreen';
import TripFormScreen from './src/screens/TripFormScreen';
import TripReceiptSelectorScreen from './src/screens/TripReceiptSelectorScreen';
import LocalScreen from './src/screens/LocalScreen';
import LocalFormScreen from './src/screens/LocalFormScreen';
import LocalReceiptSelectorScreen from './src/screens/LocalReceiptSelectorScreen';

import type { RootStackParamList, MainTabParamList } from './src/types';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

const appTheme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    primary: '#1B5E20',
    primaryContainer: '#C8E6C9',
    secondary: '#388E3C',
    secondaryContainer: '#A5D6A7',
    surface: '#FFFFFF',
    background: '#F5F5F5',
  },
};

type TabIconProps = {
  color: string;
  size: number;
};

function getTabIcon(routeName: string): keyof typeof MaterialCommunityIcons.glyphMap {
  switch (routeName) {
    case 'Home': return 'receipt';
    case 'Trips': return 'briefcase';
    case 'Local': return 'calendar-month';
    case 'Scan': return 'camera';
    case 'Import': return 'file-import';
    case 'Settings': return 'cog';
    default: return 'circle';
  }
}

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: '#1B5E20',
        tabBarInactiveTintColor: '#999',
        tabBarStyle: { backgroundColor: '#fff', borderTopColor: '#E0E0E0' },
        tabBarIcon: ({ color, size }: TabIconProps) => (
          <MaterialCommunityIcons
            name={getTabIcon(route.name)}
            size={size}
            color={color}
          />
        ),
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Receipts' }} />
      <Tab.Screen name="Trips" component={TripScreen} options={{ title: 'Trips' }} />
      <Tab.Screen name="Local" component={LocalScreen} options={{ title: 'Local' }} />
      <Tab.Screen name="Scan" component={ScanScreen} options={{ title: 'Scan' }} />
      <Tab.Screen name="Import" component={ImportScreen} options={{ title: 'Import' }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
    </Tab.Navigator>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <PaperProvider theme={appTheme}>
        <StatusBar style="light" />
        <NavigationContainer>
          <Stack.Navigator screenOptions={{ headerShown: false }}>
            <Stack.Screen name="MainTabs" component={MainTabs} />
            <Stack.Screen
              name="ReceiptForm"
              component={ReceiptFormScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <Stack.Screen
              name="TripForm"
              component={TripFormScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <Stack.Screen
              name="TripReceiptSelector"
              component={TripReceiptSelectorScreen}
              options={{ animation: 'slide_from_right' }}
            />
            <Stack.Screen
              name="LocalForm"
              component={LocalFormScreen}
              options={{ animation: 'slide_from_bottom' }}
            />
            <Stack.Screen
              name="LocalReceiptSelector"
              component={LocalReceiptSelectorScreen}
              options={{ animation: 'slide_from_right' }}
            />
          </Stack.Navigator>
        </NavigationContainer>
      </PaperProvider>
    </SafeAreaProvider>
  );
}
