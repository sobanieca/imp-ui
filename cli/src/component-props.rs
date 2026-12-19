use crate::embedded;
use crate::library_exports::{imp_module_exports, join};
use crate::lint_support::{key_name, number_text, parse};
use crate::specifiers::{IMP_MODULES, is_imp_std_specifier};
use oxc::allocator::Allocator;
use oxc::ast::AstKind;
use oxc::ast::ast::*;
use oxc::span::GetSpan;
use oxc::syntax::operator::UnaryOperator;
use std::collections::{BTreeMap, HashMap};
use std::path::{Component as PathPart, Path, PathBuf};
use std::sync::OnceLock;

#[derive(Clone, Debug, PartialEq)]
pub enum Choice {
    Text(String),
    Number(f64),
}

impl Choice {
    pub fn shown(&self) -> String {
        match self {
            Choice::Text(text) => format!("'{text}'"),
            Choice::Number(number) => number_text(*number),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Shape {
    Any,
    Text,
    Number,
    Boolean,
    Function,
    List(Option<Box<Shape>>),
    OneOf(Vec<Choice>),
    Object(Vec<(String, Shape)>),
}

impl Shape {
    pub fn described(&self) -> String {
        match self {
            Shape::Any => "anything".into(),
            Shape::Text => "a string".into(),
            Shape::Number => "a number".into(),
            Shape::Boolean => "true or false".into(),
            Shape::Function => "a function".into(),
            Shape::List(None) => "an array".into(),
            Shape::List(Some(_)) => "an array of entries".into(),
            Shape::OneOf(choices) => format!(
                "one of {}",
                choices
                    .iter()
                    .map(Choice::shown)
                    .collect::<Vec<_>>()
                    .join(", ")
            ),
            Shape::Object(entries) => format!(
                "an object of {{ {} }}",
                entries
                    .iter()
                    .map(|(key, _)| key.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            ),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct ComponentProps {
    pub name: String,
    pub props: Vec<(String, Shape)>,
}

#[derive(Clone, Debug)]
enum Raw {
    Null,
    Text(String),
    Number(f64),
    Boolean,
    Function,
    List(Vec<Item>),
    Object(Vec<Entry>),
    Name(String),
    Other(String),
}

#[derive(Clone, Debug)]
enum Item {
    Value(Raw),
    Spread(String),
}

#[derive(Clone, Debug)]
enum Entry {
    Pair(String, Raw),
    Spread(String),
    Unreadable,
}

fn raw_of(expression: &Expression, source: &str) -> Raw {
    match expression.without_parentheses() {
        Expression::NullLiteral(_) => Raw::Null,
        Expression::StringLiteral(text) => Raw::Text(text.value.display().to_string()),
        Expression::TemplateLiteral(template) if template.expressions.is_empty() => Raw::Text(
            template
                .quasis
                .first()
                .and_then(|quasi| quasi.value.cooked.as_ref())
                .map(|cooked| cooked.display().to_string())
                .unwrap_or_default(),
        ),
        Expression::NumericLiteral(number) => Raw::Number(number.value),
        Expression::UnaryExpression(unary) if unary.operator == UnaryOperator::UnaryNegation => {
            match &unary.argument {
                Expression::NumericLiteral(number) => Raw::Number(-number.value),
                _ => Raw::Other("-".into()),
            }
        }
        Expression::BooleanLiteral(_) => Raw::Boolean,
        Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_) => Raw::Function,
        Expression::ArrayExpression(array) => Raw::List(
            array
                .elements
                .iter()
                .map(|element| match element {
                    ArrayExpressionElement::SpreadElement(spread) => match &spread.argument {
                        Expression::Identifier(name) => Item::Spread(name.name.to_string()),
                        _ => Item::Value(Raw::Other("...".into())),
                    },
                    ArrayExpressionElement::Elision(_) => Item::Value(Raw::Other("hole".into())),
                    element => match element.as_expression() {
                        Some(expression) => Item::Value(raw_of(expression, source)),
                        None => Item::Value(Raw::Other("?".into())),
                    },
                })
                .collect(),
        ),
        Expression::ObjectExpression(object) => Raw::Object(
            object
                .properties
                .iter()
                .map(|property| match property {
                    ObjectPropertyKind::ObjectProperty(property) => match key_name(&property.key) {
                        Some(key) => Entry::Pair(key, raw_of(&property.value, source)),
                        None => Entry::Unreadable,
                    },
                    ObjectPropertyKind::MethodProperty(method) => match key_name(&method.key) {
                        Some(key) => Entry::Pair(key, Raw::Function),
                        None => Entry::Unreadable,
                    },
                    ObjectPropertyKind::SpreadProperty(spread) => match &spread.argument {
                        Expression::Identifier(name) => Entry::Spread(name.name.to_string()),
                        _ => Entry::Unreadable,
                    },
                })
                .collect(),
        ),
        Expression::Identifier(name) if name.name == "undefined" => Raw::Other("undefined".into()),
        Expression::Identifier(name) => Raw::Name(name.name.to_string()),
        other => {
            let span = other.span();
            Raw::Other(source[span.start as usize..span.end as usize].to_string())
        }
    }
}

fn object_entry<'r>(raw: &'r Raw, key: &str) -> Option<&'r Raw> {
    let Raw::Object(entries) = raw else {
        return None;
    };
    entries.iter().find_map(|entry| match entry {
        Entry::Pair(name, value) if name == key => Some(value),
        _ => None,
    })
}

enum Factory {
    Here,
    Imported(String),
}

struct Defined {
    tag: String,
    definition: Raw,
    span: (u32, u32),
}

#[derive(Default)]
struct Facts {
    imports: HashMap<String, (String, String)>,
    consts: HashMap<String, Raw>,
    exports: HashMap<String, String>,
    reexports: HashMap<String, (String, String)>,
    star_exports: Vec<String>,
    factories: HashMap<String, Factory>,
    components: HashMap<String, Defined>,
    definition_props: Option<Raw>,
}

fn factory_of(init: &Expression) -> Option<String> {
    let Expression::ArrowFunctionExpression(arrow) = init else {
        return None;
    };
    let Some(Expression::CallExpression(outer)) = (match &arrow.body {
        ArrowFunctionBody::FunctionBody(_) => None,
        body => body.as_expression(),
    }) else {
        return None;
    };
    let Expression::CallExpression(inner) = &outer.callee else {
        return None;
    };
    match &inner.callee {
        Expression::Identifier(identifier) => Some(identifier.name.to_string()),
        _ => None,
    }
}

fn read_declarations(
    variables: &VariableDeclaration,
    source: &str,
    component_locals: &[String],
    facts: &mut Facts,
) {
    for declarator in &variables.declarations {
        let (BindingPattern::BindingIdentifier(id), Some(init)) =
            (&declarator.id, &declarator.init)
        else {
            continue;
        };
        let name = id.name.to_string();
        if let Some(callee) = factory_of(init) {
            let factory = if callee == "defineComponent" {
                Factory::Here
            } else {
                Factory::Imported(callee)
            };
            facts.factories.insert(name.clone(), factory);
        }
        if let Expression::CallExpression(call) = init.without_parentheses()
            && let Expression::Identifier(callee) = &call.callee
            && component_locals.contains(&callee.name.to_string())
            && let (Some(Argument::StringLiteral(tag)), Some(definition)) =
                (call.arguments.first(), call.arguments.get(1))
            && let Some(definition) = definition.as_expression()
        {
            let span = match definition.without_parentheses() {
                Expression::ObjectExpression(object) => object
                    .properties
                    .iter()
                    .find_map(|property| match property {
                        ObjectPropertyKind::ObjectProperty(property)
                            if key_name(&property.key).as_deref() == Some("props") =>
                        {
                            Some(property.value.span())
                        }
                        _ => None,
                    })
                    .unwrap_or(call.span),
                _ => call.span,
            };
            facts.components.insert(
                name.clone(),
                Defined {
                    tag: tag.value.display().to_string(),
                    definition: raw_of(definition, source),
                    span: (span.start, span.end),
                },
            );
        }
        facts.consts.insert(name, raw_of(init, source));
    }
}

fn read_facts(path: &str, source: &str, resolve: &dyn Fn(&str, &str) -> Option<String>) -> Facts {
    let mut facts = Facts::default();
    let allocator = Allocator::default();
    let parsed = parse(&allocator, source);
    if !parsed.errors.is_empty() {
        return facts;
    }
    let program = parsed.semantic.nodes().program();
    let mut component_locals = Vec::new();
    for statement in &program.body {
        let Statement::ImportDeclaration(declaration) = statement else {
            continue;
        };
        let specifier = declaration.source.value.display().to_string();
        for imported in declaration.specifiers.iter().flatten() {
            match imported {
                ImportDeclarationSpecifier::ImportSpecifier(named) => {
                    let local = named.local.name.to_string();
                    let name = named.imported.name().to_string();
                    if specifier == "imp" && name == "component" {
                        component_locals.push(local.clone());
                    }
                    if let Some(target) = resolve(path, &specifier) {
                        facts.imports.insert(local, (target, name));
                    }
                }
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(namespace) => {
                    if let Some(target) = resolve(path, &specifier) {
                        facts
                            .imports
                            .insert(namespace.local.name.to_string(), (target, "*".into()));
                    }
                }
                ImportDeclarationSpecifier::ImportDefaultSpecifier(_) => {}
            }
        }
    }
    for statement in &program.body {
        match statement {
            Statement::VariableDeclaration(variables) => {
                read_declarations(variables, source, &component_locals, &mut facts);
            }
            Statement::ExportDeclaration(declaration) => {
                if let Declaration::VariableDeclaration(variables) = &declaration.declaration {
                    read_declarations(variables, source, &component_locals, &mut facts);
                    for declarator in &variables.declarations {
                        if let BindingPattern::BindingIdentifier(id) = &declarator.id {
                            facts
                                .exports
                                .insert(id.name.to_string(), id.name.to_string());
                        }
                    }
                }
            }
            Statement::ExportNamedDeclaration(declaration) => {
                for specifier in &declaration.specifiers {
                    facts.exports.insert(
                        specifier.exported.name().to_string(),
                        specifier.local.name().to_string(),
                    );
                }
            }
            Statement::ExportFromDeclaration(declaration) => {
                let Some(target) = resolve(path, &declaration.source.value.display().to_string())
                else {
                    continue;
                };
                for specifier in &declaration.specifiers {
                    facts.reexports.insert(
                        specifier.exported.name().to_string(),
                        (target.clone(), specifier.local.name().to_string()),
                    );
                }
            }
            Statement::ExportAllDeclaration(declaration) if declaration.exported.is_none() => {
                if let Some(target) = resolve(path, &declaration.source.value.display().to_string())
                {
                    facts.star_exports.push(target);
                }
            }
            _ => {}
        }
    }
    for node in parsed.semantic.nodes().iter() {
        let AstKind::ObjectProperty(property) = node.kind() else {
            continue;
        };
        if key_name(&property.key).as_deref() == Some("props")
            && let Expression::Identifier(value) = &property.value
            && facts.consts.contains_key(value.name.as_str())
        {
            facts.definition_props = Some(Raw::Name(value.name.to_string()));
        }
    }
    facts
}

type Reader = Box<dyn Fn(&str) -> Option<String>>;

type Resolver = Box<dyn Fn(&str, &str) -> Option<String>>;

pub struct DefinedHere {
    pub local: String,
    pub tag: String,
    pub span: (u32, u32),
    pub problems: Vec<String>,
}

pub struct Modules {
    read: Reader,
    resolve: Resolver,
    facts: HashMap<String, Facts>,
}

const DEPTH: usize = 16;

impl Modules {
    fn library() -> Modules {
        Modules {
            read: Box::new(|path| embedded::text(path).map(str::to_string)),
            resolve: Box::new(|from, specifier| {
                specifier.starts_with('.').then(|| join(from, specifier))
            }),
            facts: HashMap::new(),
        }
    }

    pub fn project(path: &Path, source: &str) -> Modules {
        let mut modules = Modules {
            read: Box::new(|path| std::fs::read_to_string(path).ok()),
            resolve: Box::new(|from, specifier| {
                if !specifier.starts_with("./") && !specifier.starts_with("../") {
                    return None;
                }
                let mut joined = PathBuf::new();
                for part in Path::new(from).parent()?.join(specifier).components() {
                    match part {
                        PathPart::ParentDir => {
                            joined.pop();
                        }
                        PathPart::CurDir => {}
                        other => joined.push(other),
                    }
                }
                Some(joined.to_string_lossy().into_owned())
            }),
            facts: HashMap::new(),
        };
        let key = path.to_string_lossy().into_owned();
        let facts = read_facts(&key, source, &*modules.resolve);
        modules.facts.insert(key, facts);
        modules
    }

    fn facts(&mut self, path: &str) -> &Facts {
        if !self.facts.contains_key(path) {
            let facts = match (self.read)(path) {
                Some(source) => read_facts(path, &source, &*self.resolve),
                None => Facts::default(),
            };
            self.facts.insert(path.to_string(), facts);
        }
        &self.facts[path]
    }

    fn exported_const(&mut self, path: &str, name: &str, depth: usize) -> Option<(String, Raw)> {
        if depth == 0 {
            return None;
        }
        let facts = self.facts(path);
        if let Some(local) = facts.exports.get(name).cloned() {
            return self.named(path, &local, depth - 1);
        }
        if let Some((target, local)) = facts.reexports.get(name).cloned() {
            return self.exported_const(&target, &local, depth - 1);
        }
        let stars = facts.star_exports.clone();
        stars
            .iter()
            .find_map(|target| self.exported_const(target, name, depth - 1))
    }

    fn named(&mut self, path: &str, name: &str, depth: usize) -> Option<(String, Raw)> {
        if depth == 0 {
            return None;
        }
        let facts = self.facts(path);
        if let Some(raw) = facts.consts.get(name) {
            return Some((path.to_string(), raw.clone()));
        }
        let (target, imported) = facts.imports.get(name)?.clone();
        self.exported_const(&target, &imported, depth - 1)
    }

    fn shape(&mut self, path: &str, raw: &Raw, problems: &mut Vec<String>, depth: usize) -> Shape {
        if depth == 0 {
            return Shape::Any;
        }
        match raw {
            Raw::Null => Shape::Any,
            Raw::Text(_) => Shape::Text,
            Raw::Number(_) => Shape::Number,
            Raw::Boolean => Shape::Boolean,
            Raw::Function => Shape::Function,
            Raw::Name(name) => match self.named(path, name, depth - 1) {
                Some((home, raw)) => self.shape(&home, &raw, problems, depth - 1),
                None => {
                    problems.push(format!("'{name}' is not a constant imp lint can read"));
                    Shape::Any
                }
            },
            Raw::List(items) => {
                let Some(values) = self.list(path, items, depth - 1) else {
                    problems.push("an array spreads a value imp lint cannot read".into());
                    return Shape::Any;
                };
                match values.as_slice() {
                    [] => Shape::List(None),
                    [(home, item)] => {
                        Shape::List(Some(Box::new(self.shape(home, item, problems, depth - 1))))
                    }
                    _ => {
                        let choices: Option<Vec<Choice>> = values
                            .iter()
                            .map(|(_, value)| match value {
                                Raw::Text(text) => Some(Choice::Text(text.clone())),
                                Raw::Number(number) => Some(Choice::Number(*number)),
                                _ => None,
                            })
                            .collect();
                        match choices {
                            Some(choices) => Shape::OneOf(choices),
                            None => {
                                problems.push(
                                    "a list of allowed values holds strings or numbers".into(),
                                );
                                Shape::Any
                            }
                        }
                    }
                }
            }
            Raw::Object(_) => match self.object(path, raw, problems, depth - 1) {
                Some(entries) => Shape::Object(entries),
                None => Shape::Any,
            },
            Raw::Other(text) => {
                problems.push(format!("{text} is not a shape"));
                Shape::Any
            }
        }
    }

    fn list(&mut self, path: &str, items: &[Item], depth: usize) -> Option<Vec<(String, Raw)>> {
        let mut values = Vec::new();
        for item in items {
            match item {
                Item::Value(raw) => values.push((path.to_string(), raw.clone())),
                Item::Spread(name) => {
                    let (home, Raw::List(inner)) = self.named(path, name, depth)? else {
                        return None;
                    };
                    values.extend(self.list(&home, &inner, depth.checked_sub(1)?)?);
                }
            }
        }
        Some(values)
    }

    fn object(
        &mut self,
        path: &str,
        raw: &Raw,
        problems: &mut Vec<String>,
        depth: usize,
    ) -> Option<Vec<(String, Shape)>> {
        if depth == 0 {
            return None;
        }
        let (home, raw) = match raw {
            Raw::Name(name) => self.named(path, name, depth - 1)?,
            other => (path.to_string(), other.clone()),
        };
        let Raw::Object(entries) = raw else {
            return None;
        };
        let mut shapes: Vec<(String, Shape)> = Vec::new();
        for entry in &entries {
            match entry {
                Entry::Pair(key, value) => {
                    let shape = self.shape(&home, value, problems, depth - 1);
                    shapes.retain(|(known, _)| known != key);
                    shapes.push((key.clone(), shape));
                }
                Entry::Spread(name) => {
                    let Some(inner) =
                        self.object(&home, &Raw::Name(name.clone()), problems, depth - 1)
                    else {
                        problems.push(format!("'...{name}' is not an object imp lint can read"));
                        return None;
                    };
                    for (key, shape) in inner {
                        shapes.retain(|(known, _)| *known != key);
                        shapes.push((key, shape));
                    }
                }
                Entry::Unreadable => {
                    problems.push(
                        "imp lint cannot read a computed key or a spread of an expression".into(),
                    );
                    return None;
                }
            }
        }
        Some(shapes)
    }

    fn definition_props(&mut self, path: &str, defined_name: &str) -> Option<ComponentProps> {
        let props = self.facts(path).definition_props.clone()?;
        let props = self.object(path, &props, &mut Vec::new(), DEPTH)?;
        Some(ComponentProps {
            name: defined_name.to_string(),
            props,
        })
    }

    fn defined_props(
        &mut self,
        path: &str,
        definition: &Raw,
        problems: &mut Vec<String>,
    ) -> Option<Vec<(String, Shape)>> {
        let definition = match definition {
            Raw::Name(name) => self.named(path, name, DEPTH)?.1,
            other => other.clone(),
        };
        let props = object_entry(&definition, "props")?.clone();
        let entries = self.object(path, &props, problems, DEPTH);
        if entries.is_none() && problems.is_empty() {
            problems.push("props must be an object".into());
        }
        entries
    }

    pub fn component(&mut self, path: &str, name: &str) -> Option<ComponentProps> {
        self.component_within(path, name, DEPTH)
    }

    fn component_within(&mut self, path: &str, name: &str, depth: usize) -> Option<ComponentProps> {
        if depth == 0 {
            return None;
        }
        let facts = self.facts(path);
        if let Some((target, local)) = facts.reexports.get(name).cloned() {
            return self.component_within(&target, &local, depth - 1);
        }
        if let Some(local) = facts.exports.get(name).cloned() {
            return self.local_component(path, &local, name, depth - 1);
        }
        let stars = facts.star_exports.clone();
        stars
            .iter()
            .find_map(|target| self.component_within(target, name, depth - 1))
    }

    pub fn local_component(
        &mut self,
        path: &str,
        local: &str,
        exported: &str,
        depth: usize,
    ) -> Option<ComponentProps> {
        if depth == 0 {
            return None;
        }
        let facts = self.facts(path);
        if let Some(defined) = facts.components.get(local) {
            let tag = defined.tag.clone();
            let definition = defined.definition.clone();
            let props = self.defined_props(path, &definition, &mut Vec::new())?;
            return Some(ComponentProps { name: tag, props });
        }
        match facts.factories.get(local) {
            Some(Factory::Here) => self.definition_props(path, exported),
            Some(Factory::Imported(callee)) => {
                let (target, _) = facts.imports.get(callee)?.clone();
                self.definition_props(&target, exported)
            }
            None => {
                let (target, imported) = facts.imports.get(local)?.clone();
                self.component_within(&target, &imported, depth - 1)
            }
        }
    }

    pub fn namespace(&mut self, path: &str, local: &str) -> Option<String> {
        match self.facts(path).imports.get(local) {
            Some((target, star)) if star == "*" => Some(target.clone()),
            _ => None,
        }
    }

    pub fn defined_here(&mut self, path: &str) -> Vec<DefinedHere> {
        let defined: Vec<(String, String, Raw, (u32, u32))> = self
            .facts(path)
            .components
            .iter()
            .map(|(local, defined)| {
                (
                    local.clone(),
                    defined.tag.clone(),
                    defined.definition.clone(),
                    defined.span,
                )
            })
            .collect();
        defined
            .into_iter()
            .map(|(local, tag, definition, span)| {
                let mut problems = Vec::new();
                let has_props = match &definition {
                    Raw::Object(_) => object_entry(&definition, "props").is_some(),
                    _ => true,
                };
                if has_props {
                    self.defined_props(path, &definition, &mut problems);
                }
                DefinedHere {
                    local,
                    tag,
                    span,
                    problems,
                }
            })
            .collect()
    }
}

pub fn std_components() -> &'static BTreeMap<&'static str, BTreeMap<String, ComponentProps>> {
    static PROPS: OnceLock<BTreeMap<&'static str, BTreeMap<String, ComponentProps>>> =
        OnceLock::new();
    PROPS.get_or_init(|| {
        let mut modules = Modules::library();
        let exports = imp_module_exports();
        IMP_MODULES
            .iter()
            .filter(|(specifier, _)| is_imp_std_specifier(specifier))
            .map(|(specifier, file)| {
                let barrel = format!("lib/src/{file}");
                let components = exports
                    .get(specifier)
                    .into_iter()
                    .flatten()
                    .filter_map(|name| {
                        modules
                            .component(&barrel, name)
                            .map(|props| (name.clone(), props))
                    })
                    .collect();
                (*specifier, components)
            })
            .collect()
    })
}
