/**
 * The `modules.ts` source the parser specs read, and the tree the reference parser builds from it.
 *
 * @module code/__test-utils__/cases/modules
 */

/** File name, source text and reference parser tree of this case */
export const MODULES = {
  name: 'modules.ts',
  source: `import 'side-effect'
import defaultName from 'a'
import * as namespace from 'b'
import { named, renamed as alias, 'string name' as stringName, default as defaultAlias } from 'c'
import defaultAgain, { other } from 'd'
import defaultWithNamespace, * as everything from 'e'
import type TypeDefault from 'f'
import type { TypeNamed, type Inner } from 'g'
import type * as TypeNamespace from 'h'
import { type Mixed, value } from 'i'
import json from 'j' with { type: 'json' }
import quotedAttributes from 'j2' with { 'type': 'json', other: 'x' }
import asserted from 'k' assert { type: 'json' }
import required = require('l')
import aliased = namespace.member
import type typedEquals = require('m')
import { type as typeNamed, type type as typeType } from 'n'
import {} from 'o'
import type from 'y'
import type from from 'z'
export {}
export { named, alias as renamed, stringName as 'string export', defaultName as default }
export { reexported } from 'p'
export { reexportedType as type, type TypeReexport } from 'q'
export type { TypeOnly } from 'r'
export type { LocalType }
export * from 's'
export * as star from 't'
export * as 'string star' from 'u'
export type * from 'v'
export type * as types from 'w'
export const constant = 1
export let variable = 2
export var old = 3
export function fn() {}
export async function asyncFn() {}
export function* gen() {}
export class Klass {}
export abstract class AbstractKlass {}
export interface Interface {}
export type Alias = string
export enum Enumeration {}
export const enum ConstEnumeration {}
export namespace Namespace {}
export declare const ambient: number
export declare function ambientFn(): void
export import namespaced = Namespace
export default function () {}
export as namespace Global
export = constant
import { with as withName } from 'x' with { type: 'json' }
`,
  tree: `Program 0-1827 sourceType="module"
  ImportDeclaration 0-20 importKind="value"
    Literal 7-20 raw="'side-effect'"
  ImportDeclaration 21-48 importKind="value"
    ImportDefaultSpecifier 28-39
      Identifier 28-39 name="defaultName"
    Literal 45-48 raw="'a'"
  ImportDeclaration 49-79 importKind="value"
    ImportNamespaceSpecifier 56-70
      Identifier 61-70 name="namespace"
    Literal 76-79 raw="'b'"
  ImportDeclaration 80-177 importKind="value"
    ImportSpecifier 89-94 importKind="value"
      Identifier 89-94 name="named"
      Identifier 89-94 name="named"
    ImportSpecifier 96-112 importKind="value"
      Identifier 96-103 name="renamed"
      Identifier 107-112 name="alias"
    ImportSpecifier 114-141 importKind="value"
      Literal 114-127 raw="'string name'"
      Identifier 131-141 name="stringName"
    ImportSpecifier 143-166 importKind="value"
      Identifier 143-150 name="default"
      Identifier 154-166 name="defaultAlias"
    Literal 174-177 raw="'c'"
  ImportDeclaration 178-217 importKind="value"
    ImportDefaultSpecifier 185-197
      Identifier 185-197 name="defaultAgain"
    ImportSpecifier 201-206 importKind="value"
      Identifier 201-206 name="other"
      Identifier 201-206 name="other"
    Literal 214-217 raw="'d'"
  ImportDeclaration 218-271 importKind="value"
    ImportDefaultSpecifier 225-245
      Identifier 225-245 name="defaultWithNamespace"
    ImportNamespaceSpecifier 247-262
      Identifier 252-262 name="everything"
    Literal 268-271 raw="'e'"
  ImportDeclaration 272-304 importKind="type"
    ImportDefaultSpecifier 284-295
      Identifier 284-295 name="TypeDefault"
    Literal 301-304 raw="'f'"
  ImportDeclaration 305-351 importKind="type"
    ImportSpecifier 319-328 importKind="value"
      Identifier 319-328 name="TypeNamed"
      Identifier 319-328 name="TypeNamed"
    ImportSpecifier 330-340 importKind="type"
      Identifier 335-340 name="Inner"
      Identifier 335-340 name="Inner"
    Literal 348-351 raw="'g'"
  ImportDeclaration 352-391 importKind="type"
    ImportNamespaceSpecifier 364-382
      Identifier 369-382 name="TypeNamespace"
    Literal 388-391 raw="'h'"
  ImportDeclaration 392-429 importKind="value"
    ImportSpecifier 401-411 importKind="type"
      Identifier 406-411 name="Mixed"
      Identifier 406-411 name="Mixed"
    ImportSpecifier 413-418 importKind="value"
      Identifier 413-418 name="value"
      Identifier 413-418 name="value"
    Literal 426-429 raw="'i'"
  ImportDeclaration 430-472 importKind="value"
    ImportDefaultSpecifier 437-441
      Identifier 437-441 name="json"
    Literal 447-450 raw="'j'"
    ImportAttribute 458-470
      Identifier 458-462 name="type"
      Literal 464-470 raw="'json'"
  ImportDeclaration 473-542 importKind="value"
    ImportDefaultSpecifier 480-496
      Identifier 480-496 name="quotedAttributes"
    Literal 502-506 raw="'j2'"
    ImportAttribute 514-528
      Literal 514-520 raw="'type'"
      Literal 522-528 raw="'json'"
    ImportAttribute 530-540
      Identifier 530-535 name="other"
      Literal 537-540 raw="'x'"
  ImportDeclaration 543-591 importKind="value"
    ImportDefaultSpecifier 550-558
      Identifier 550-558 name="asserted"
    Literal 564-567 raw="'k'"
    ImportAttribute 577-589
      Identifier 577-581 name="type"
      Literal 583-589 raw="'json'"
  TSImportEqualsDeclaration 592-622 importKind="value"
    Identifier 599-607 name="required"
    TSExternalModuleReference 610-622
      Literal 618-621 raw="'l'"
  TSImportEqualsDeclaration 623-656 importKind="value"
    Identifier 630-637 name="aliased"
    TSQualifiedName 640-656
      Identifier 640-649 name="namespace"
      Identifier 650-656 name="member"
  TSImportEqualsDeclaration 657-695 importKind="type"
    Identifier 669-680 name="typedEquals"
    TSExternalModuleReference 683-695
      Literal 691-694 raw="'m'"
  ImportDeclaration 696-756 importKind="value"
    ImportSpecifier 705-722 importKind="value"
      Identifier 705-709 name="type"
      Identifier 713-722 name="typeNamed"
    ImportSpecifier 724-745 importKind="type"
      Identifier 729-733 name="type"
      Identifier 737-745 name="typeType"
    Literal 753-756 raw="'n'"
  ImportDeclaration 757-775 importKind="value"
    Literal 772-775 raw="'o'"
  ImportDeclaration 776-796 importKind="value"
    ImportDefaultSpecifier 783-787
      Identifier 783-787 name="type"
    Literal 793-796 raw="'y'"
  ImportDeclaration 797-822 importKind="type"
    ImportDefaultSpecifier 809-813
      Identifier 809-813 name="from"
    Literal 819-822 raw="'z'"
  ExportNamedDeclaration 823-832 exportKind="value"
  ExportNamedDeclaration 833-922 exportKind="value"
    ExportSpecifier 842-847 exportKind="value"
      Identifier 842-847 name="named"
      Identifier 842-847 name="named"
    ExportSpecifier 849-865 exportKind="value"
      Identifier 849-854 name="alias"
      Identifier 858-865 name="renamed"
    ExportSpecifier 867-896 exportKind="value"
      Identifier 867-877 name="stringName"
      Literal 881-896 raw="'string export'"
    ExportSpecifier 898-920 exportKind="value"
      Identifier 898-909 name="defaultName"
      Identifier 913-920 name="default"
  ExportNamedDeclaration 923-953 exportKind="value"
    ExportSpecifier 932-942 exportKind="value"
      Identifier 932-942 name="reexported"
      Identifier 932-942 name="reexported"
    Literal 950-953 raw="'p'"
  ExportNamedDeclaration 954-1015 exportKind="value"
    ExportSpecifier 963-985 exportKind="value"
      Identifier 963-977 name="reexportedType"
      Identifier 981-985 name="type"
    ExportSpecifier 987-1004 exportKind="type"
      Identifier 992-1004 name="TypeReexport"
      Identifier 992-1004 name="TypeReexport"
    Literal 1012-1015 raw="'q'"
  ExportNamedDeclaration 1016-1049 exportKind="type"
    ExportSpecifier 1030-1038 exportKind="value"
      Identifier 1030-1038 name="TypeOnly"
      Identifier 1030-1038 name="TypeOnly"
    Literal 1046-1049 raw="'r'"
  ExportNamedDeclaration 1050-1075 exportKind="type"
    ExportSpecifier 1064-1073 exportKind="value"
      Identifier 1064-1073 name="LocalType"
      Identifier 1064-1073 name="LocalType"
  ExportAllDeclaration 1076-1093 exportKind="value"
    Literal 1090-1093 raw="'s'"
  ExportAllDeclaration 1094-1119 exportKind="value"
    Identifier 1106-1110 name="star"
    Literal 1116-1119 raw="'t'"
  ExportAllDeclaration 1120-1154 exportKind="value"
    Literal 1132-1145 raw="'string star'"
    Literal 1151-1154 raw="'u'"
  ExportAllDeclaration 1155-1177 exportKind="type"
    Literal 1174-1177 raw="'v'"
  ExportAllDeclaration 1178-1209 exportKind="type"
    Identifier 1195-1200 name="types"
    Literal 1206-1209 raw="'w'"
  ExportNamedDeclaration 1210-1235 exportKind="value"
    VariableDeclaration 1217-1235 kind=const
      VariableDeclarator 1223-1235
        Identifier 1223-1231 name="constant"
        Literal 1234-1235 raw="1"
  ExportNamedDeclaration 1236-1259 exportKind="value"
    VariableDeclaration 1243-1259 kind=let
      VariableDeclarator 1247-1259
        Identifier 1247-1255 name="variable"
        Literal 1258-1259 raw="2"
  ExportNamedDeclaration 1260-1278 exportKind="value"
    VariableDeclaration 1267-1278 kind=var
      VariableDeclarator 1271-1278
        Identifier 1271-1274 name="old"
        Literal 1277-1278 raw="3"
  ExportNamedDeclaration 1279-1302 exportKind="value"
    FunctionDeclaration 1286-1302
      Identifier 1295-1297 name="fn"
      BlockStatement 1300-1302
  ExportNamedDeclaration 1303-1337 exportKind="value"
    FunctionDeclaration 1310-1337 async=true
      Identifier 1325-1332 name="asyncFn"
      BlockStatement 1335-1337
  ExportNamedDeclaration 1338-1363 exportKind="value"
    FunctionDeclaration 1345-1363 generator=true
      Identifier 1355-1358 name="gen"
      BlockStatement 1361-1363
  ExportNamedDeclaration 1364-1385 exportKind="value"
    ClassDeclaration 1371-1385
      Identifier 1377-1382 name="Klass"
      ClassBody 1383-1385
  ExportNamedDeclaration 1386-1424 exportKind="value"
    ClassDeclaration 1393-1424 abstract=true
      Identifier 1408-1421 name="AbstractKlass"
      ClassBody 1422-1424
  ExportNamedDeclaration 1425-1454 exportKind="type"
    TSInterfaceDeclaration 1432-1454
      Identifier 1442-1451 name="Interface"
      TSInterfaceBody 1452-1454
  ExportNamedDeclaration 1455-1481 exportKind="type"
    TSTypeAliasDeclaration 1462-1481
      Identifier 1467-1472 name="Alias"
      TSStringKeyword 1475-1481
  ExportNamedDeclaration 1482-1508 exportKind="value"
    TSEnumDeclaration 1489-1508
      Identifier 1494-1505 name="Enumeration"
      TSEnumBody 1506-1508
  ExportNamedDeclaration 1509-1546 exportKind="value"
    TSEnumDeclaration 1516-1546 const=true
      Identifier 1527-1543 name="ConstEnumeration"
      TSEnumBody 1544-1546
  ExportNamedDeclaration 1547-1576 exportKind="value"
    TSModuleDeclaration 1554-1576 kind=namespace
      Identifier 1564-1573 name="Namespace"
      TSModuleBlock 1574-1576
  ExportNamedDeclaration 1577-1613 exportKind="type"
    VariableDeclaration 1584-1613 kind=const declare=true
      VariableDeclarator 1598-1613
        Identifier 1598-1613 name="ambient"
          TSTypeAnnotation 1605-1613
            TSNumberKeyword 1607-1613
  ExportNamedDeclaration 1614-1655 exportKind="type"
    TSDeclareFunction 1621-1655 declare=true
      Identifier 1638-1647 name="ambientFn"
      TSTypeAnnotation 1649-1655
        TSVoidKeyword 1651-1655
  ExportNamedDeclaration 1656-1692 exportKind="value"
    TSImportEqualsDeclaration 1663-1692 importKind="value"
      Identifier 1670-1680 name="namespaced"
      Identifier 1683-1692 name="Namespace"
  ExportDefaultDeclaration 1693-1722 exportKind="value"
    FunctionDeclaration 1708-1722
      BlockStatement 1720-1722
  TSNamespaceExportDeclaration 1723-1749
    Identifier 1743-1749 name="Global"
  TSExportAssignment 1750-1767
    Identifier 1759-1767 name="constant"
  ImportDeclaration 1768-1826 importKind="value"
    ImportSpecifier 1777-1793 importKind="value"
      Identifier 1777-1781 name="with"
      Identifier 1785-1793 name="withName"
    Literal 1801-1804 raw="'x'"
    ImportAttribute 1812-1824
      Identifier 1812-1816 name="type"
      Literal 1818-1824 raw="'json'"
`,
}
