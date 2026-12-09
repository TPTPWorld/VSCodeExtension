grammar TPTP_optimized;

tptp_file
    : tptp_input* EOF
    ;

tptp_input
    : annotated_formula
    | include
    ;

annotated_formula
    : thf_annotated
    | tff_annotated
    | tcf_annotated
    | fof_annotated
    | cnf_annotated
    | tpi_annotated
    ;

tpi_annotated
    : 'tpi' '(' name ',' formula_role ',' fof_formula annotations ')' '.'
    ;

thf_annotated
    : 'thf' '(' name ',' formula_role ',' thf_formula annotations ')' '.'
    ;

tff_annotated
    : 'tff' '(' name ',' formula_role ',' tff_formula annotations ')' '.'
    ;

tcf_annotated
    : 'tcf' '(' name ',' formula_role ',' tcf_formula annotations ')' '.'
    ;

fof_annotated
    : 'fof' '(' name ',' formula_role ',' fof_formula annotations ')' '.'
    ;

cnf_annotated
    : 'cnf' '(' name ',' formula_role ',' cnf_formula annotations ')' '.'
    ;

annotations
    : ',' source optional_info
    | nothing
    ;

formula_role
    : lower_word_token ('-' general_term)?
    ;

thf_formula
    : thf_logic_formula
    | typeable_atom (':' thf_top_level_type | '<<' atomic_type)
    | '(' thf_atom_typing ')'
    | Dollar_word '<<' atomic_type
    | Dollar_dollar_word '<<' atomic_type
    ;

thf_logic_formula
    : thf_quantified_formula ((nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)? | Arrow (thf_unitary_formula | thf_mapping_type) | (Star thf_unitary_formula)+ | (Plus thf_unitary_formula)+)
    | thf_atomic_formula ((nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)? | '!=' thf_unitary_term (nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)? | '=' thf_unitary_term (nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)? | Arrow (thf_unitary_formula | thf_mapping_type) | (Star thf_unitary_formula)+ | (Plus thf_unitary_formula)+ | '==' thf_logic_formula)
    | Upper_word ((nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)? | '!=' thf_unitary_term (nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)? | '=' thf_unitary_term (nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)? | Arrow (thf_unitary_formula | thf_mapping_type) | (Star thf_unitary_formula)+ | (Plus thf_unitary_formula)+)
    | '(' thf_logic_formula ')' ((nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)? | '!=' thf_unitary_term (nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)? | '=' thf_unitary_term (nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)? | Arrow (thf_unitary_formula | thf_mapping_type) | (Star thf_unitary_formula)+ | (Plus thf_unitary_formula)+)
    | thf_prefix_unary (nonassoc_connective thf_unit_formula | (Vline thf_unit_formula)+ | ('&' thf_unit_formula)+ | ('@' thf_unit_formula)+)?
    | thf_sequent
    ;

thf_unit_formula
    : thf_quantified_formula
    | thf_atomic_formula ('!=' thf_unitary_term | '=' thf_unitary_term)?
    | Upper_word ('!=' thf_unitary_term | '=' thf_unitary_term)?
    | '(' thf_logic_formula ')' ('!=' thf_unitary_term | '=' thf_unitary_term)?
    | thf_prefix_unary
    ;

thf_preunit_formula
    : thf_unitary_formula
    | thf_prefix_unary
    ;

thf_unitary_formula
    : thf_quantified_formula
    | thf_atomic_formula
    | Upper_word
    | '(' thf_logic_formula ')'
    ;

thf_quantified_formula
    : thf_quantification thf_unit_formula
    ;

thf_quantification
    : thf_quantifier '[' thf_variable_list ']' ':'
    ;

thf_variable_list
    : thf_typed_variable (',' thf_typed_variable)*
    ;

thf_typed_variable
    : Upper_word ':' thf_top_level_type
    ;

thf_prefix_unary
    : thf_unary_connective thf_preunit_formula
    ;

thf_atomic_formula
    : atomic_word ('(' thf_formula_list ')')?
    | thf_tuple
    | Dollar_word ('(' thf_formula_list ')')?
    | thf_defined_term
    | '(' thf_conn_term ')'
    | nhf_long_connective
    | thf_let
    | Dollar_dollar_word ('(' thf_formula_list ')')?
    ;

thf_defined_term
    : defined_term
    | th1_defined_term
    ;

thf_let
    : '$let' '(' thf_let_types ',' thf_let_defns ',' thf_logic_formula ')'
    ;

thf_let_types
    : thf_atom_typing
    | '[' thf_atom_typing_list ']'
    ;

thf_atom_typing_list
    : thf_atom_typing (',' thf_atom_typing)*
    ;

thf_let_defns
    : thf_let_defn
    | '[' thf_let_defn_list ']'
    ;

thf_let_defn
    : thf_logic_formula ':=' thf_logic_formula
    ;

thf_let_defn_list
    : thf_let_defn (',' thf_let_defn)*
    ;

thf_unitary_term
    : thf_atomic_formula
    | Upper_word
    | '(' thf_logic_formula ')'
    ;

thf_conn_term
    : nonassoc_connective
    | assoc_connective
    | '='
    | '!='
    | thf_unary_connective
    ;

thf_tuple
    : '[' (']' | thf_formula_list ']')
    ;

thf_formula_list
    : thf_logic_formula comma_thf_logic_formula*
    ;

comma_thf_logic_formula
    : ',' thf_logic_formula
    ;

thf_atom_typing
    : typeable_atom ':' thf_top_level_type
    | '(' thf_atom_typing ')'
    ;

thf_top_level_type
    : thf_quantified_formula (Arrow (thf_unitary_formula | thf_mapping_type) | ('@' thf_unit_formula)+)?
    | thf_atomic_formula (Arrow (thf_unitary_formula | thf_mapping_type) | ('!=' thf_unitary_term | '=' thf_unitary_term)? ('@' thf_unit_formula)+)?
    | Upper_word (Arrow (thf_unitary_formula | thf_mapping_type) | ('!=' thf_unitary_term | '=' thf_unitary_term)? ('@' thf_unit_formula)+)?
    | '(' thf_logic_formula ')' (Arrow (thf_unitary_formula | thf_mapping_type) | ('!=' thf_unitary_term | '=' thf_unitary_term)? ('@' thf_unit_formula)+)?
    | thf_prefix_unary ('@' thf_unit_formula)+
    ;

thf_mapping_type
    : thf_unitary_formula (Arrow thf_unitary_formula)+
    ;

thf_definition
    : thf_atomic_formula '==' thf_logic_formula
    ;

thf_sequent
    : thf_tuple '-->' thf_tuple
    ;

tff_formula
    : tff_logic_formula
    | typeable_atom (':' tff_top_level_type | '<<' atomic_type)
    | '(' tff_atom_typing ')'
    | Dollar_word '<<' atomic_type
    | Dollar_dollar_word '<<' atomic_type
    ;

tff_logic_formula
    : tff_quantified_formula (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?
    | tff_atomic_formula ((nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '!=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '==' tff_term)
    | Upper_word (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?
    | '(' tff_logic_formula ')' ((nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '!=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?)
    | tff_prefix_unary (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?
    | defined_term ('!=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?)
    | txf_tuple ('!=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?)
    | Upper_word ('!=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?)
    | txf_sequent
    ;

tff_unit_formula
    : tff_quantified_formula
    | tff_atomic_formula ('!=' tff_unitary_term | '=' tff_unitary_term)?
    | Upper_word (('!=' tff_unitary_term | '=' tff_unitary_term))?
    | '(' tff_logic_formula ')' ('!=' tff_unitary_term | '=' tff_unitary_term)?
    | tff_prefix_unary
    | defined_term ('!=' tff_unitary_term | '=' tff_unitary_term)
    | txf_tuple ('!=' tff_unitary_term | '=' tff_unitary_term)
    ;

tff_preunit_formula
    : tff_unitary_formula
    | tff_prefix_unary
    ;

tff_unitary_formula
    : tff_quantified_formula
    | tff_atomic_formula
    | Upper_word
    | '(' tff_logic_formula ')'
    ;

tff_quantified_formula
    : tff_quantifier '[' tff_variable_list ']' ':' tff_unit_formula
    ;

tff_variable_list
    : tff_variable (',' tff_variable)*
    ;

tff_variable
    : Upper_word (':' tff_atomic_type)?
    ;

tff_prefix_unary
    : tff_unary_connective tff_preunit_formula
    ;

tff_atomic_formula
    : tff_plain_atomic
    | tff_defined_plain
    | tff_system_atomic
    ;

tff_plain_atomic
    : atomic_word ('(' tff_arguments ')')?
    ;

tff_defined_plain
    : Dollar_word ('(' tff_arguments ')')?
    | nxf_atom
    | txf_let
    ;

tff_system_atomic
    : Dollar_dollar_word ('(' tff_arguments ')')?
    ;

txf_let
    : '$let' '(' txf_let_types ',' txf_let_defns ',' tff_term ')'
    ;

txf_let_types
    : tff_atom_typing
    | '[' tff_atom_typing_list ']'
    ;

tff_atom_typing_list
    : tff_atom_typing (',' tff_atom_typing)*
    ;

txf_let_defns
    : txf_let_defn
    | '[' txf_let_defn_list ']'
    ;

txf_let_defn
    : txf_let_lhs ':=' tff_term
    ;

txf_let_lhs
    : tff_plain_atomic
    | txf_tuple
    ;

txf_let_defn_list
    : txf_let_defn (',' txf_let_defn)*
    ;

nxf_atom
    : nxf_long_connective '@' '(' tff_arguments ')'
    ;

tff_term
    : tff_quantified_formula (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?
    | tff_atomic_formula ((nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '!=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '==' tff_term)
    | Upper_word ((nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | ('!=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?))
    | '(' tff_logic_formula ')' ((nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '!=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?)
    | tff_prefix_unary (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?
    | defined_term (('!=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?))?
    | txf_tuple (('!=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)? | '=' tff_unitary_term (nonassoc_connective tff_unit_formula | (Vline tff_unit_formula)+ | ('&' tff_unit_formula)+)?) | '-->' txf_tuple)?
    ;

tff_unitary_term
    : tff_atomic_formula
    | defined_term
    | txf_tuple
    | Upper_word
    | '(' tff_logic_formula ')'
    ;

txf_tuple
    : '[' (']' | tff_arguments ']')
    ;

tff_arguments
    : tff_term comma_tff_term*
    ;

comma_tff_term
    : ',' tff_term
    ;

tff_atom_typing
    : typeable_atom ':' tff_top_level_type
    | '(' tff_atom_typing ')'
    ;

tff_top_level_type
    : tff_atomic_type (Arrow tff_atomic_type)?
    | '(' (tff_xprod_type ')' Arrow tff_atomic_type | tff_non_atomic_type ')')
    | tf1_quantified_type
    ;

tff_non_atomic_type
    : tff_mapping_type
    | tf1_quantified_type
    | '(' tff_non_atomic_type ')'
    ;

tf1_quantified_type
    : type_quantifier '[' tff_variable_list ']' ':' tff_monotype
    ;

tff_monotype
    : tff_atomic_type
    | '(' tff_mapping_type ')'
    | tf1_quantified_type
    ;

tff_unitary_type
    : tff_atomic_type
    | '(' tff_xprod_type ')'
    ;

tff_atomic_type
    : atomic_word ('(' tff_type_arguments ')')?
    | Dollar_word
    | Upper_word
    | '(' tff_atomic_type ')'
    | txf_tuple_type
    ;

tff_type_arguments
    : tff_atomic_type (',' tff_atomic_type)*
    ;

tff_mapping_type
    : tff_unitary_type Arrow tff_atomic_type
    ;

tff_xprod_type
    : tff_unitary_type (Star tff_atomic_type)+
    ;

txf_tuple_type
    : '[' tff_type_list ']'
    ;

tff_type_list
    : tff_top_level_type (',' tff_top_level_type)*
    ;

txf_definition
    : tff_atomic_formula '==' tff_term
    ;

txf_sequent
    : txf_tuple '-->' txf_tuple
    ;

nhf_long_connective
    : '{' ntf_connective_name ('}' | '(' nhf_parameter_list ')' '}')
    ;

nhf_parameter_list
    : nhf_parameter (',' nhf_parameter)*
    ;

nhf_parameter
    : ntf_index
    | thf_definition
    ;

nxf_long_connective
    : '{' ntf_connective_name ('}' | '(' nxf_parameter_list ')' '}')
    ;

nxf_parameter_list
    : nxf_parameter (',' nxf_parameter)*
    ;

nxf_parameter
    : ntf_index
    | txf_definition
    ;

ntf_connective_name
    : Dollar_word
    | Dollar_dollar_word
    ;

ntf_index
    : Hash tff_unitary_term
    ;

ntf_short_connective
    : '[' '.' ']'
    | Less_sign '.' Arrow
    | '{' '.' '}'
    | '(' '.' ')'
    ;

tcf_formula
    : tcf_logic_formula
    | tff_atom_typing
    ;

tcf_logic_formula
    : tcf_quantified_formula
    | cnf_formula
    ;

tcf_quantified_formula
    : '!' '[' tff_variable_list ']' ':' tcf_logic_formula
    ;

fof_formula
    : fof_logic_formula
    | fof_sequent
    ;

fof_logic_formula
    : fof_unit_formula (nonassoc_connective fof_unit_formula | (Vline fof_unit_formula)+ | ('&' fof_unit_formula)+)?
    ;

fof_unit_formula
    : fof_quantified_formula
    | fof_plain_term (('=' fof_term | '!=' fof_term))?
    | fof_defined_plain_term
    | fof_defined_term ('=' fof_term | '!=' fof_term)
    | fof_system_term (('=' fof_term | '!=' fof_term))?
    | Upper_word ('=' fof_term | '!=' fof_term)
    | '(' fof_logic_formula ')'
    | '~' fof_unit_formula
    ;

fof_quantified_formula
    : fof_quantifier '[' fof_variable_list ']' ':' fof_unit_formula
    ;

fof_variable_list
    : Upper_word (',' Upper_word)*
    ;

fof_atomic_formula
    : fof_plain_term ('=' fof_term)?
    | fof_defined_plain_term ('=' fof_term)?
    | defined_term '=' fof_term
    | fof_system_term ('=' fof_term)?
    | Upper_word '=' fof_term
    ;

fof_plain_term
    : atomic_word ('(' fof_arguments ')')?
    ;

fof_defined_term
    : defined_term
    | fof_defined_plain_term
    ;

fof_defined_plain_term
    : Dollar_word ('(' fof_arguments ')')?
    ;

fof_system_term
    : Dollar_dollar_word ('(' fof_arguments ')')?
    ;

fof_arguments
    : fof_term (',' fof_term)*
    ;

fof_term
    : fof_function_term
    | Upper_word
    ;

fof_function_term
    : fof_plain_term
    | fof_defined_term
    | fof_system_term
    ;

fof_sequent
    : fof_formula_tuple '-->' fof_formula_tuple
    | '(' fof_sequent ')'
    ;

fof_formula_tuple
    : '[' (']' | fof_formula_tuple_list ']')
    ;

fof_formula_tuple_list
    : fof_logic_formula comma_fof_logic_formula*
    ;

comma_fof_logic_formula
    : ',' fof_logic_formula
    ;

cnf_formula
    : cnf_disjunction
    | '(' cnf_formula ')'
    ;

cnf_disjunction
    : cnf_literal (Vline cnf_literal)*
    ;

cnf_literal
    : fof_plain_term (('=' fof_term)? | '!=' fof_term)
    | fof_defined_plain_term ('=' fof_term)?
    | defined_term '=' fof_term
    | fof_system_term ('=' fof_term)?
    | Upper_word ('=' fof_term | '!=' fof_term)
    | '~' (fof_atomic_formula | '(' fof_atomic_formula ')')
    | fof_defined_term '!=' fof_term
    | fof_system_term '!=' fof_term
    ;

thf_quantifier
    : tff_quantifier
    | th0_quantifier
    | type_quantifier
    ;

thf_unary_connective
    : '~'
    | ntf_short_connective
    ;

th0_quantifier
    : '^'
    | '@+'
    | '@-'
    ;

type_quantifier
    : '!>'
    | '?*'
    ;

tff_unary_connective
    : '~'
    | ntf_short_connective
    ;

tff_quantifier
    : fof_quantifier
    | Hash
    ;

fof_quantifier
    : '!'
    | '?'
    ;

nonassoc_connective
    : '<=>'
    | '=>'
    | '<='
    | '<~>'
    | '~' Vline
    | '~&'
    ;

assoc_connective
    : Vline
    | '&'
    ;

typeable_atom
    : atomic_word
    | Distinct_object
    ;

atomic_type
    : typeable_atom
    | Dollar_word
    | Dollar_dollar_word
    ;

th1_defined_term
    : '!!'
    | '??'
    | '@@+'
    | '@@-'
    | '@='
    ;

defined_term
    : number
    | Distinct_object
    ;

source
    : dag_source
    | internal_source
    | file_source
    | '[' sources ']'
    ;

sources
    : source (',' source)*
    ;

dag_source
    : name
    | inference_record
    ;

inference_record
    : 'inference' '(' atomic_word ',' general_list ',' parents ')'
    ;

internal_source
    : 'introduced' '(' atomic_word ',' general_list ',' parents ')'
    ;

file_source
    : 'file' '(' atomic_word file_info ')'
    ;

file_info
    : ',' name
    | nothing
    ;

parents
    : '[' (']' | parent_list ']')
    ;

parent_list
    : parent_info comma_parent_info*
    ;

comma_parent_info
    : ',' parent_info
    ;

parent_info
    : source parent_details
    ;

parent_details
    : ':' general_term
    | nothing
    ;

optional_info
    : ',' general_list
    | nothing
    ;

include
    : 'include' '(' atomic_word include_optionals ')' '.'
    ;

include_optionals
    : nothing
    | ',' formula_selection (',' name)?
    ;

formula_selection
    : '[' name_list ']'
    | Star
    ;

name_list
    : name (',' name)*
    ;

general_term
    : general_data (':' general_term)?
    | general_list
    ;

general_data
    : atomic_word ('(' general_terms ')')?
    | Upper_word
    | number
    | Distinct_object
    | formula_data
    ;

formula_data
    : '$thf' '(' thf_formula ')'
    | '$tff' '(' tff_formula ')'
    | '$fof' '(' fof_formula ')'
    | '$cnf' '(' cnf_formula ')'
    | '$fot' '(' fof_term ')'
    ;

general_list
    : '[' (']' | general_terms ']')
    ;

general_terms
    : general_term comma_general_term*
    ;

comma_general_term
    : ',' general_term
    ;

name
    : atomic_word
    | Integer
    ;

atomic_word
    : lower_word_token
    | Single_quoted
    | Back_quoted
    ;

number
    : Integer
    | Rational
    | Real
    ;

nothing
    :
    ;

lower_word_token
    : Lower_word
    | 'cnf'
    | 'file'
    | 'fof'
    | 'include'
    | 'inference'
    | 'introduced'
    | 'tcf'
    | 'tff'
    | 'thf'
    | 'tpi'
    ;

Single_quoted
    : Single_quote Sq_char Sq_char* Single_quote
    ;

Back_quoted
    : Back_quote Upper_word
    ;

Distinct_object
    : Double_quote Do_char Do_char* Double_quote
    ;

Dollar_word
    : Dollar Alpha_numeric*
    ;

Dollar_dollar_word
    : Dollar Dollar Alpha_numeric*
    ;

Upper_word
    : Upper_alpha Alpha_numeric*
    ;

Lower_word
    : Lower_alpha Alpha_numeric*
    ;

Real
    : Signed_real
    | Unsigned_real
    ;

fragment Signed_real
    : Sign Unsigned_real
    ;

fragment Unsigned_real
    : Decimal_fraction
    | Decimal_exponent
    ;

fragment Decimal_exponent
    : ( Integer_digits | Decimal_fraction ) Exponent Exp_integer
    ;

fragment Decimal_fraction
    : Unsigned_integer Dot Integer_digits
    ;

fragment Exp_integer
    : Signed_exp_integer
    | Integer_digits
    ;

fragment Signed_exp_integer
    : Sign Integer_digits
    ;

Rational
    : Signed_rational
    | Unsigned_rational
    ;

fragment Signed_rational
    : Sign Unsigned_rational
    ;

fragment Unsigned_rational
    : Unsigned_integer Slash Positive_integer
    ;

Integer
    : Signed_integer
    | Unsigned_integer
    ;

fragment Signed_integer
    : Sign Unsigned_integer
    ;

fragment Unsigned_integer
    : Zero_numeric
    | Positive_integer
    ;

fragment Positive_integer
    : Non_zero_numeric Numeric*
    ;

fragment Integer_digits
    : Numeric Numeric*
    ;

Slash
    : Slash_char
    ;

Slosh
    : Slosh_char
    ;

Vline
    : [|]
    ;

Star
    : [*]
    ;

Plus
    : [+]
    ;

Arrow
    : [>]
    ;

Less_sign
    : [<]
    ;

Hash
    : [#]
    ;

Comment
    : ( Comment_line | Comment_block )
    -> channel(HIDDEN);

Comment_line
    : Percentage_sign Comment_char*
    ;

fragment Comment_block
    : Slash_char Star Not_star_slash Star Star* Slash_char
    ;

fragment Not_star_slash
    : ( ~[*]* [*] [*]* ~[/*] )* ~[*]*
    ;

fragment Percentage_sign
    : [%]
    ;

fragment Double_quote
    : ["]
    ;

fragment Do_char
    : [\u0020-\u0021\u0023-\u005B\u005D-\u007E]
    | [\\] ["\\]
    ;

fragment Single_quote
    : [']
    ;

fragment Back_quote
    : [`]
    ;

fragment Sq_char
    : [\u0020-\u0026\u0028-\u005B\u005D-\u007E]
    | [\\] ['\\]
    ;

fragment Sign
    : [+\-]
    ;

fragment Dot
    : [.]
    ;

fragment Exponent
    : [Ee]
    ;

fragment Slash_char
    : [/]
    ;

fragment Slosh_char
    : [\\]
    ;

fragment Zero_numeric
    : [0]
    ;

fragment Non_zero_numeric
    : [1-9]
    ;

fragment Numeric
    : [0-9]
    ;

fragment Lower_alpha
    : [a-z]
    ;

fragment Upper_alpha
    : [A-Z]
    ;

fragment Underscore
    : [_]
    ;

fragment Alpha
    : Lower_alpha
    | Upper_alpha
    ;

fragment Alpha_numeric
    : Lower_alpha
    | Upper_alpha
    | Numeric
    | Underscore
    ;

fragment Dollar
    : [$]
    ;

fragment Comment_char
    : ~[\r\n]
    ;

WS
    : [ \t\r\n]+ -> skip
    ;
