//! `new Worker(new URL('./work.js', import.meta.url))` and `new SharedWorker(...)`: the one shape
//! that names the module of a Web Worker statically. The build bundles that module as an entry of
//! its own and rewrites the literal to the built file; the dead-code check follows it. Any other
//! `new URL('./file', import.meta.url)` names a file beside the source, which the build does not ship.

use oxc::allocator::Allocator;
use oxc::ast::ast::*;
use oxc::ast_visit::Visit;
use oxc::span::GetSpan;

/// The literal of the URL of a worker that `expression` starts, if it has the static shape.
pub fn worker_url<'e, 'a>(expression: &'e NewExpression<'a>) -> Option<&'e StringLiteral<'a>> {
    let Expression::Identifier(callee) = &expression.callee else {
        return None;
    };
    if callee.name != "Worker" && callee.name != "SharedWorker" {
        return None;
    }
    let Some(Argument::NewExpression(url)) = expression.arguments.first() else {
        return None;
    };
    module_url(url)
        .filter(|literal| literal.value.starts_with("./") || literal.value.starts_with("../"))
}

/// The literal of `new URL('<literal>', import.meta.url)`.
fn module_url<'e, 'a>(expression: &'e NewExpression<'a>) -> Option<&'e StringLiteral<'a>> {
    let Expression::Identifier(callee) = &expression.callee else {
        return None;
    };
    if callee.name != "URL" || expression.arguments.len() != 2 {
        return None;
    }
    let Argument::StringLiteral(literal) = &expression.arguments[0] else {
        return None;
    };
    let Argument::StaticMemberExpression(base) = &expression.arguments[1] else {
        return None;
    };
    let import_meta_url =
        matches!(base.object, Expression::ImportMeta(_)) && base.property.name == "url";
    import_meta_url.then_some(literal)
}

pub struct WorkerUrl {
    /// The byte range of the string literal, quotes included.
    pub start: usize,
    pub end: usize,
    pub specifier: String,
}

#[derive(Default)]
pub struct ModuleUrls {
    pub workers: Vec<WorkerUrl>,
    /// The specifier of each other file. A path from the root of the site and a full URL are not
    /// relative to the module, so they are not in the list.
    pub assets: Vec<String>,
}

/// Every URL that a module resolves against its own address, in source order. A module that does
/// not parse has none: the bundler reports its syntax error itself.
pub fn find_module_urls(source: &str) -> ModuleUrls {
    let mut finder = Finder::default();
    if !source.contains("import.meta.url") {
        return finder.0;
    }
    let allocator = Allocator::default();
    let parsed = oxc::parser::Parser::new(&allocator, source, oxc::span::SourceType::mjs()).parse();
    if !parsed.diagnostics.has_errors() {
        finder.visit_program(&parsed.program);
    }
    finder.0
}

#[derive(Default)]
struct Finder(ModuleUrls);

impl<'a> Visit<'a> for Finder {
    fn visit_new_expression(&mut self, expression: &NewExpression<'a>) {
        if let Some(literal) = worker_url(expression) {
            let span = literal.span();
            self.0.workers.push(WorkerUrl {
                start: span.start as usize,
                end: span.end as usize,
                specifier: literal.value.display().to_string(),
            });
            for argument in expression.arguments.iter().skip(1) {
                self.visit_argument(argument);
            }
            return;
        }
        if let Some(literal) = module_url(expression) {
            let specifier = literal.value.display().to_string();
            if !specifier.starts_with('/') && !specifier.contains("://") {
                self.0.assets.push(specifier);
            }
        }
        oxc::ast_visit::walk::walk_new_expression(self, expression);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn specifiers(source: &str) -> Vec<String> {
        find_module_urls(source)
            .workers
            .into_iter()
            .map(|url| url.specifier)
            .collect()
    }

    #[test]
    fn finds_module_and_shared_workers() {
        let source = "const a = new Worker(new URL('./a.js', import.meta.url), { type: 'module' });\n\
                      const b = new SharedWorker(new URL(\"../b.js\", import.meta.url));";
        assert_eq!(specifiers(source), ["./a.js", "../b.js"]);
    }

    #[test]
    fn the_range_covers_the_literal_with_its_quotes() {
        let source = "new Worker(new URL('./a.js', import.meta.url))";
        let url = &find_module_urls(source).workers[0];
        assert_eq!(&source[url.start..url.end], "'./a.js'");
    }

    #[test]
    fn ignores_other_shapes() {
        let source = "new Worker('./a.js');\n\
                      new Worker(new URL(name, import.meta.url));\n\
                      new Worker(new URL('./a.js', location.href));\n\
                      new Worker(new URL('/a.js', import.meta.url));\n\
                      new Image(new URL('./a.png', import.meta.url));\n\
                      new URL('./a.js', import.meta.url);";
        assert!(specifiers(source).is_empty());
    }
    #[test]
    fn finds_the_other_files_of_a_module() {
        let source = "fetch(new URL('./a.png', import.meta.url));\n\
                      new Worker(new URL('./work.js', import.meta.url), { type: 'module' });\n\
                      new Image(new URL('b.png?v=1', import.meta.url));\n\
                      new URL('/c.png', import.meta.url);\n\
                      new URL('https://example.com/d.png', import.meta.url);\n\
                      new URL('./e.png', location.href);\n\
                      new URL(name, import.meta.url);";
        assert_eq!(find_module_urls(source).assets, ["./a.png", "b.png?v=1"]);
    }
}
