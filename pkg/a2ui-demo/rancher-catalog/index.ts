import { Catalog } from '@a2ui/web_core/catalog';
import { defineVueCatalog } from '../a2ui-vue';
import { basicSchemaCatalog, basicVueCatalog } from '../a2ui-vue/basic';
import Button from './Button.vue';
import Card from './Card.vue';
import ChoicePicker from './ChoicePicker.vue';
import CodeBlock from './CodeBlock.vue';
import Divider from './Divider.vue';
import ResourceSummary from './ResourceSummary.vue';
import Section from './Section.vue';
import SecretField from './SecretField.vue';
import ResourceList from './ResourceList.vue';
import DataTable from './DataTable.vue';
import TableRow from './TableRow.vue';
import UsageSparkline from './UsageSparkline.vue';
import VolumeUsage from './VolumeUsage.vue';
import ResourceMap from './ResourceMap.vue';
import Query from './Query.vue';
import EmptyState from './EmptyState.vue';
import TextField from './TextField.vue';
import Tabs from './Tabs.vue';
import dashboardCatalogDocument from './dashboard-catalog.json';

/**
 * The Basic Catalog rendered with Rancher Components where one fits, falling
 * back to the host-neutral components for the rest (Text, Row, Column, List).
 * Every fallback and workaround is recorded in docs/gap-log.md.
 */
export const rancherVueCatalog = defineVueCatalog(basicSchemaCatalog, {
  ...basicVueCatalog.components,
  Button,
  Card,
  ChoicePicker,
  Divider,
  Tabs,
  TextField,
});

/**
 * Components that only make sense in Dashboard. Declared as a JSON Schema
 * catalog document, so the same file can be given to a model as the catalog
 * it may use. Agents opt in per component with `"@catalogId"`.
 */
export const dashboardSchemaCatalog = Catalog.fromJson(dashboardCatalogDocument, '1.0');

export const DASHBOARD_CATALOG_ID = dashboardSchemaCatalog.id;

export const dashboardVueCatalog = defineVueCatalog(dashboardSchemaCatalog, {
  ResourceSummary, ResourceList, CodeBlock, Section, SecretField, DataTable, TableRow, UsageSparkline, VolumeUsage, ResourceMap, Query, EmptyState
});

export {
  LIVE_RESOURCE_KEY, provideLiveResourceStatus, resourceRefKey, useLiveResourceStatus,
  type LiveResourceResolver, type LiveResourceStatus, type ResourceRef
} from './live-resource';
export {
  SECRET_VALUES_KEY, createSecretValues, provideSecretValues, useSecretValues, type SecretValues
} from './secret-values';
export {
  RESOURCE_LIST_KEY, provideResourceList, useResourceList,
  type LiveResourceList, type ResourceListItem, type ResourceListQuery, type ResourceListResolver
} from './live-list';
export {
  USAGE_KEY, provideUsage, useUsage, type LiveUsage, type UsageMetric, type UsageQuery, type UsageResolver, type UsageSample
} from './live-usage';
export {
  VOLUME_KEY, provideVolume, useVolume, type LiveVolume, type VolumeQuery, type VolumeReading, type VolumeResolver
} from './live-volume';
export {
  RESOURCE_MAP_KEY, provideResourceMap, useResourceMap, type LiveResourceMap, type ResourceMapQuery, type ResourceMapResolver
} from './live-map';
export {
  QUERY_KEY, provideQuery, useQuery, type LiveQuery, type QueryRequest, type QueryResolver, type QueryRow
} from './live-query';
