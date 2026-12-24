import {Platform} from 'react-native';

// On Android 7 and 8, use the platform face instead of a downloaded font.
// All other devices share one registration for Inter Regular.
export const sansFamily = Platform?.OS === 'android' && Number(Platform.Version) < 28
  ? 'sans-serif'
  : 'InterRegular';
