import { Catalog } from '@a2ui/web_core/catalog';
import {
  BASIC_FUNCTIONS, BasicCatalogThemeSchema, ButtonApi, CardApi, ChoicePickerApi, ColumnApi, DividerApi, ListApi, RowApi, TabsApi, TextApi, TextFieldApi
} from '@a2ui/web_core/catalogs/basic/v1';
import { defineVueCatalog } from '../catalog';
import Button from './Button.vue';
import Card from './Card.vue';
import ChoicePicker from './ChoicePicker.vue';
import Column from './Column.vue';
import Divider from './Divider.vue';
import List from './List.vue';
import Row from './Row.vue';
import Tabs from './Tabs.vue';
import Text from './Text.vue';
import TextField from './TextField.vue';

export const BASIC_CATALOG_ID = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';

/**
 * The Basic Catalog's component schemas and functions without its Lit element
 * implementations, which `basicCatalog` from web_core references and would
 * pull into the bundle. Only the components this adapter renders are listed;
 * a payload using any other Basic component fails validation visibly.
 */
export const basicSchemaCatalog = new Catalog(
  BASIC_CATALOG_ID,
  '1.0',
  [TextApi, RowApi, ColumnApi, ListApi, CardApi, DividerApi, ButtonApi, TextFieldApi, TabsApi, ChoicePickerApi],
  BASIC_FUNCTIONS,
  { themeSchema: BasicCatalogThemeSchema }
);

/** Unstyled Vue rendering of the Basic Catalog subset, with no host dependencies. */
export const basicVueCatalog = defineVueCatalog(basicSchemaCatalog, {
  Text, Row, Column, List, Card, Divider, Button, TextField, Tabs, ChoicePicker
});
