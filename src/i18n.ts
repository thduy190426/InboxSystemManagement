import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import resourcesToBackend from 'i18next-resources-to-backend';

const SUPPORTED_LANGUAGES = new Set(['vi', 'en']);

const BOOT_NAMESPACES = [
  'translation',
  'common',
  'app',
  'api',
  'auth',
  'nav',
  'accountSwitcher',
  'notfound',
];

const FEATURE_NAMESPACES = new Set([
  'panels',
  'admin',
  'settings',
  'profile',
  'notifications',
  'chatapp',
  'story',
  'help',
  'tutorial',
  'privacy',
  'terms',
]);

const bootLocaleCache: Record<string, Record<string, any>> = {};
const featureLocaleCache: Record<string, Record<string, any>> = {};

function normalizeLocaleLanguage(language: string): 'vi' | 'en' {
  const base = String(language || 'vi').split('-')[0].toLowerCase();
  return SUPPORTED_LANGUAGES.has(base) ? (base as 'vi' | 'en') : 'vi';
}

async function loadBootLocaleData(language: string): Promise<Record<string, any>> {
  const lng = normalizeLocaleLanguage(language);
  if (bootLocaleCache[lng]) {
    return bootLocaleCache[lng];
  }
  const mod = await import(`./locales/${lng}/boot.json`);
  const data = (mod.default || mod) as Record<string, any>;
  bootLocaleCache[lng] = data;
  return data;
}

async function loadFeatureNamespaceData(language: string, namespace: string): Promise<Record<string, any>> {
  const lng = normalizeLocaleLanguage(language);
  const cacheKey = `${lng}:${namespace}`;
  if (featureLocaleCache[cacheKey]) {
    return featureLocaleCache[cacheKey];
  }
  const mod = await import(`./locales/${lng}/${namespace}.json`);
  const data = (mod.default || mod) as Record<string, any>;
  featureLocaleCache[cacheKey] = data;
  return data;
}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .use(
    resourcesToBackend(async (language: string, namespace: string) => {
      const lng = normalizeLocaleLanguage(language);
      if (FEATURE_NAMESPACES.has(namespace)) {
        const [nsData, bootData] = await Promise.all([
          loadFeatureNamespaceData(lng, namespace),
          loadBootLocaleData(lng),
        ]);
        // Mirror feature namespace under default 'translation' bundle so dot-notation i18n.t('<ns>.key') works seamlessly.
        i18n.addResourceBundle(lng, 'translation', { [namespace]: nsData }, true, false);
        if (bootData.accountSwitcher) {
          return {
            ...nsData,
            accountSwitcher: {
              ...bootData.accountSwitcher,
              ...(nsData.accountSwitcher || {}),
            },
          };
        }
        return nsData;
      }

      const bootData = await loadBootLocaleData(lng);
      if (namespace && namespace !== 'translation') {
        const nsData = bootData[namespace] || {};
        if (bootData.accountSwitcher) {
          return {
            ...nsData,
            accountSwitcher: {
              ...bootData.accountSwitcher,
              ...(nsData.accountSwitcher || {}),
            },
          };
        }
        return nsData;
      }
      return bootData;
    })
  )
  .init({
    fallbackLng: 'vi',
    defaultNS: 'translation',
    ns: BOOT_NAMESPACES,
    debug: false,
    interpolation: {
      escapeValue: false,
    }
  });

function syncDocumentLang(lng?: string) {
  if (typeof document !== 'undefined' && lng) {
    document.documentElement.lang = lng.split('-')[0]
  }
}

syncDocumentLang(i18n.resolvedLanguage || i18n.language || 'vi')
i18n.on('languageChanged', syncDocumentLang)

export default i18n;

