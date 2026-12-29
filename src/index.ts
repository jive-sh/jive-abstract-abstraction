/**
 * The public surface of jive-abstract-abstraction, the abstract that abstracts extend.
 *
 * What lives here: the shape of an abstract's package.json (`jive.abstract` beside jive-abstract-library's blocks),
 * the template step an abstract's build runs (`buildTemplate`), and the template format in both directions, which
 * the build writes and `jive create` renders (`encodeTemplate`, `renderTemplate`, `templateInputNames`), with the
 * published manifest create reads (`PublishedAbstractManifest`), and the code an abstract supplies for `jive create`
 * (`AbstractCreate`: choice inputs and the post-template hook), what its hook may do on Jive (`JiveAccount`), with the inputs create asks for (`createInputs`).
 */

export {
  ABSTRACT_CREATE_EXPORT,
  CreateInput,
  JiveAccount,
  createInputs,
  readAbstractCreate,
  type AbstractCreate,
  type AfterTemplateInput,
  type IJiveAccount,
  type NamedCreateInput,
  type OrganizationHosting,
} from "./internal/public/create";

export {
  AbstractSchema,
  PackageJsonSchema,
  PublishedAbstractManifest,
  TEMPLATE_DIRECTORY,
  TEMPLATE_FILE_SUFFIX,
  TEMPLATE_SOURCE_DIRECTORY,
  genPackageJsonSchema,
  type AbstractConfig,
  type PackageJson,
} from "./internal/public/manifest";

export { BUILD_TARGET_ENV_VAR_NAME, CROSS_COMPILE_ONLY_TARGETS, buildTemplate, isCrossCompileOnlyTarget } from "./internal/public/template-build";

export { encodeTemplate, renderTemplate, templateInputNames, type EncodedTemplate, type TemplateFile } from "./internal/public/template-format";
