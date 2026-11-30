import { defineVueCatalog } from '../a2ui-vue';
import { basicSchemaCatalog, basicVueCatalog } from '../a2ui-vue/basic';
import Button from './Button.vue';
import Card from './Card.vue';
import Divider from './Divider.vue';
import TextField from './TextField.vue';

/**
 * The Basic Catalog rendered with Rancher Components where one fits, falling
 * back to the host-neutral components for the rest (Text, Row, Column, List).
 * Every fallback and workaround is recorded in docs/gap-log.md.
 */
export const rancherVueCatalog = defineVueCatalog(basicSchemaCatalog, {
  ...basicVueCatalog.components,
  Button,
  Card,
  Divider,
  TextField,
});
