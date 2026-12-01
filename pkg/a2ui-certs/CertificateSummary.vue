<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useStore } from 'vuex';
import { useRoute } from 'vue-router';
import { BadgeState } from '@components/BadgeState';
import { useI18n } from '@shell/composables/useI18n';
import { CERTIFICATE_TYPE, daysUntil, readyCondition } from './certificate';

// One Certificate, read live from the cluster: the agent only names it.
const props = defineProps<{ namespace?: string; name?: string }>();

const store = useStore();
const route = useRoute();
const { t } = useI18n(store);
const failed = ref(false);

const id = computed(() => `${ props.namespace }/${ props.name }`);
const certificate = computed(() => (props.namespace && props.name ? store.getters['cluster/byId'](CERTIFICATE_TYPE, id.value) : undefined));
const ready = computed(() => readyCondition(certificate.value));
const isReady = computed(() => ready.value?.status === 'True');
const expiresIn = computed(() => daysUntil(certificate.value?.status?.notAfter));
const renewsIn = computed(() => daysUntil(certificate.value?.status?.renewalTime));
const detailRoute = computed(() => (route?.params?.cluster ? {
  name:   'c-cluster-product-resource-namespace-id',
  params: {
    cluster: route.params.cluster, product: 'explorer', resource: CERTIFICATE_TYPE, namespace: props.namespace, id: props.name
  },
} : undefined));

onMounted(async() => {
  if (!props.namespace || !props.name) {
    return;
  }
  try {
    // The store keeps a found resource watched, so the summary follows renewals.
    await store.dispatch('cluster/find', { type: CERTIFICATE_TYPE, id: id.value });
  } catch {
    failed.value = true;
  }
});
</script>

<template>
  <div
    class="certificate-summary"
    data-testid="a2ui-certificate-summary"
  >
    <div class="identity">
      <span class="kind">{{ t('a2uiCerts.kind') }}</span>
      <router-link
        v-if="detailRoute"
        :to="detailRoute"
        class="name"
      >
        {{ name }}
      </router-link>
      <span
        v-else
        class="name"
      >{{ name }}</span>
      <span class="muted">{{ t('a2uiCerts.inNamespace', { namespace }, true) }}</span>
      <BadgeState
        v-if="certificate"
        :color="isReady ? 'bg-success' : 'bg-error'"
        :label="t(isReady ? 'a2uiCerts.ready' : 'a2uiCerts.notReady')"
      />
    </div>
    <p
      v-if="failed"
      class="muted"
    >
      {{ t('a2uiCerts.notFound') }}
    </p>
    <p
      v-else-if="!certificate"
      class="muted"
    >
      {{ t('a2uiCerts.loading') }}
    </p>
    <dl
      v-else
      class="facts"
    >
      <dt>{{ t('a2uiCerts.issuer') }}</dt>
      <dd>{{ certificate.spec?.issuerRef?.kind || 'Issuer' }} {{ certificate.spec?.issuerRef?.name }}</dd>
      <template v-if="expiresIn !== undefined">
        <dt>{{ t('a2uiCerts.expires') }}</dt>
        <dd>{{ t('a2uiCerts.inDays', { days: expiresIn, date: new Date(certificate.status.notAfter).toLocaleDateString() }, true) }}</dd>
      </template>
      <template v-if="renewsIn !== undefined">
        <dt>{{ t('a2uiCerts.renews') }}</dt>
        <dd>{{ t('a2uiCerts.inDays', { days: renewsIn, date: new Date(certificate.status.renewalTime).toLocaleDateString() }, true) }}</dd>
      </template>
      <dt>{{ t('a2uiCerts.renewBefore') }}</dt>
      <dd>{{ certificate.spec?.renewBefore || t('a2uiCerts.defaultRenewBefore') }}</dd>
      <dt>{{ t('a2uiCerts.dnsNames') }}</dt>
      <dd>{{ (certificate.spec?.dnsNames || []).join(', ') || '—' }}</dd>
      <template v-if="!isReady && ready?.message">
        <dt>{{ t('a2uiCerts.reason') }}</dt>
        <dd>{{ ready.reason }}: {{ ready.message }}</dd>
      </template>
    </dl>
  </div>
</template>

<style lang="scss" scoped>
.certificate-summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.identity {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.kind,
.muted {
  color: var(--muted);
}

.name {
  font-weight: 600;
}

.facts {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 4px 16px;
  margin: 0;

  dt {
    color: var(--muted);
  }

  dd {
    margin: 0;
  }
}
</style>
